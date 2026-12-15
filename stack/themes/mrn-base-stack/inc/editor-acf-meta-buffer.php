<?php
/**
 * Write the values ACF adds and deletes during an editor save with a few
 * statements instead of one per value.
 *
 * Runs while editor save transactions are on (MRN_EDITOR_SAVE_TRANSACTION) and
 * the save keeps the page's runtime metadata cache; the
 * mrn_base_stack_bulk_acf_meta_enabled filter turns it off. Deleting or moving
 * a builder row shifts every row after it, and ACF then deletes each shifted
 * row's values and writes them again under the new row number, one
 * delete_metadata() / update_metadata() call per value: a lookup and a write
 * each, plus MainWP Child's change log per row. On a server where each query
 * costs a fraction of a millisecond that is most of the save.
 *
 * While ACF writes the page (acf/save_post at priority 10), a delete of a whole
 * key, an add, and an update of a key that is held or that the page lacks are
 * held instead of written. Reads of a held key are answered from the held
 * values, exactly as a read after the write would be; a read of all keys
 * writes what is held first. An update of an existing key keeps core's path.
 * Every add / update / delete short-circuit filter is still asked per call.
 * Right after ACF's save the held writes run inside the save transaction: one
 * DELETE per batch of keys, then multi-row INSERTs in the original order. If a
 * statement fails, they are rolled back and replayed through the metadata API
 * one by one, as before.
 *
 * The per-row add_post_meta / added_post_meta and delete_post_meta /
 * deleted_post_meta actions do not fire for held writes; the page's metadata
 * cache is cleared and the posts last-changed time updated once instead.
 *
 * @package mrn-base-stack
 */

/**
 * Whether ACF's writes for the page may be held on this request.
 *
 * @return bool
 */
function mrn_base_stack_bulk_acf_meta_enabled() {
	return function_exists( 'mrn_base_stack_save_transaction_enabled' ) && mrn_base_stack_save_transaction_enabled()
		&& (bool) apply_filters( 'mrn_base_stack_bulk_acf_meta_enabled', true );
}

/**
 * The held writes.
 *
 * Inserts are kept in call order as [key, value, value as a read returns it].
 *
 * @return array{post: int, asking: bool, flushing: bool, deleted: array<string, true>, inserts: array<int, array{0: string, 1: mixed, 2: mixed}>, by_key: array<string, array<int, int>>, seq: int}
 */
function &mrn_base_stack_bulk_acf_meta_state() {
	static $state = array(
		'post'     => 0,
		'asking'   => false,
		'flushing' => false,
		'deleted'  => array(),
		'inserts'  => array(),
		'by_key'   => array(),
		'seq'      => 0,
	);
	return $state;
}

/**
 * Start holding the page's writes just before ACF saves its values.
 *
 * Only while the save transaction is open for this page and keeps its runtime
 * metadata cache (no persistent object cache).
 *
 * @param mixed $post_id ACF post ID.
 * @return void
 */
function mrn_base_stack_bulk_acf_meta_begin( $post_id ) {
	mrn_base_stack_bulk_acf_meta_flush();
	$state         = &mrn_base_stack_bulk_acf_meta_state();
	$state['post'] = 0;
	if ( ! is_numeric( $post_id ) || (int) $post_id <= 0 || ! mrn_base_stack_bulk_acf_meta_enabled() || ! function_exists( 'mrn_base_stack_save_transaction_state' ) ) {
		return;
	}
	$transaction = mrn_base_stack_save_transaction_state();
	if ( 'acf:' . (int) $post_id !== $transaction['label'] || (int) $post_id !== (int) $transaction['keep'] ) {
		return;
	}
	$state['post'] = (int) $post_id;
}
// After the transaction opens (PHP_INT_MIN) and the lazy-row refill (1), before ACF's save (10).
add_action( 'acf/save_post', 'mrn_base_stack_bulk_acf_meta_begin', 9 );

/**
 * Write what was held as soon as ACF's save is done.
 *
 * @return void
 */
function mrn_base_stack_bulk_acf_meta_end() {
	mrn_base_stack_bulk_acf_meta_flush();
	$state         = &mrn_base_stack_bulk_acf_meta_state();
	$state['post'] = 0;
}
add_action( 'acf/save_post', 'mrn_base_stack_bulk_acf_meta_end', 11 );
// Never let held writes outlive the transaction, which commits at PHP_INT_MAX.
add_action( 'acf/save_post', 'mrn_base_stack_bulk_acf_meta_end', PHP_INT_MAX - 1 );

/**
 * Whether a write or read for this object goes through the held values.
 *
 * @param mixed $object_id Object ID.
 * @param mixed $meta_key  Meta key.
 * @return bool
 */
function mrn_base_stack_bulk_acf_meta_holds( $object_id, $meta_key ) {
	$state = mrn_base_stack_bulk_acf_meta_state();
	return $state['post'] > 0 && ! $state['flushing'] && ! $state['asking'] && (int) $object_id === $state['post'] && is_string( $meta_key ) && '' !== $meta_key;
}

/**
 * The key's values as a read would return them, or null if the key is not held.
 *
 * @param string $meta_key Meta key.
 * @return array<int, mixed>|null
 */
function mrn_base_stack_bulk_acf_meta_held( $meta_key ) {
	$state = mrn_base_stack_bulk_acf_meta_state();
	if ( isset( $state['by_key'][ $meta_key ] ) ) {
		$values = array();
		foreach ( $state['by_key'][ $meta_key ] as $seq ) {
			$values[] = $state['inserts'][ $seq ][2];
		}
		return $values;
	}
	return isset( $state['deleted'][ $meta_key ] ) ? array() : null;
}

/**
 * Whether the page's stored values (written ones only) hold the key.
 *
 * @param int    $post_id  Page ID.
 * @param string $meta_key Meta key.
 * @return bool
 */
function mrn_base_stack_bulk_acf_meta_stored_has( $post_id, $meta_key ) {
	$cache = wp_cache_get( $post_id, 'post_meta' );
	if ( ! is_array( $cache ) ) {
		$cache = update_meta_cache( 'post', array( $post_id ) );
		$cache = isset( $cache[ $post_id ] ) ? $cache[ $post_id ] : array();
	}
	return isset( $cache[ $meta_key ] );
}

/**
 * Forget the key's held inserts.
 *
 * @param string $meta_key Meta key.
 * @return void
 */
function mrn_base_stack_bulk_acf_meta_drop( $meta_key ) {
	$state = &mrn_base_stack_bulk_acf_meta_state();
	if ( isset( $state['by_key'][ $meta_key ] ) ) {
		foreach ( $state['by_key'][ $meta_key ] as $seq ) {
			unset( $state['inserts'][ $seq ] );
		}
		unset( $state['by_key'][ $meta_key ] );
	}
}

/**
 * Hold one inserted value.
 *
 * @param string $meta_key Meta key.
 * @param mixed  $value    Sanitized, unslashed value.
 * @return void
 */
function mrn_base_stack_bulk_acf_meta_hold( $meta_key, $value ) {
	$state  = &mrn_base_stack_bulk_acf_meta_state();
	$stored = maybe_serialize( $value );
	// A native read returns the stored string (or SQL NULL), unserialized.
	$read = null === $stored ? null : maybe_unserialize( (string) $stored );

	$seq                            = ++$state['seq'];
	$state['inserts'][ $seq ]       = array( $meta_key, $value, $read );
	$state['by_key'][ $meta_key ][] = $seq;
}

/**
 * Hold add_metadata() for the page.
 *
 * @param mixed  $check     Earlier filters' result.
 * @param int    $object_id Object ID.
 * @param string $meta_key  Meta key.
 * @param mixed  $value     Sanitized, unslashed value.
 * @param bool   $unique    Whether the key must be unique.
 * @return mixed
 */
function mrn_base_stack_bulk_acf_meta_add( $check, $object_id, $meta_key, $value, $unique = false ) {
	if ( null !== $check || ! mrn_base_stack_bulk_acf_meta_holds( $object_id, $meta_key ) ) {
		return $check;
	}
	if ( $unique ) {
		mrn_base_stack_bulk_acf_meta_flush();
		return $check;
	}
	if ( null === mrn_base_stack_bulk_acf_meta_held( $meta_key ) && mrn_base_stack_bulk_acf_meta_stored_has( (int) $object_id, $meta_key ) ) {
		// Another value of an existing key: keep the rows the page has.
		return $check;
	}
	mrn_base_stack_bulk_acf_meta_hold( $meta_key, $value );
	return true;
}
add_filter( 'add_post_metadata', 'mrn_base_stack_bulk_acf_meta_add', PHP_INT_MAX, 5 );

/**
 * Hold update_metadata() of a held key or a key the page lacks.
 *
 * An existing key is left to core, which compares it with the cache and
 * updates it in place. For a key the page lacks core would call
 * add_metadata(), so add_post_metadata is asked, as core would.
 *
 * @param mixed  $check      Earlier filters' result.
 * @param int    $object_id  Object ID.
 * @param string $meta_key   Meta key.
 * @param mixed  $value      Sanitized, unslashed value.
 * @param mixed  $prev_value Only update rows holding this value.
 * @return mixed
 */
function mrn_base_stack_bulk_acf_meta_update( $check, $object_id, $meta_key, $value, $prev_value = '' ) {
	if ( null !== $check || ! mrn_base_stack_bulk_acf_meta_holds( $object_id, $meta_key ) ) {
		return $check;
	}
	$post_id = (int) $object_id;
	$held    = mrn_base_stack_bulk_acf_meta_held( $meta_key );
	if ( '' !== $prev_value && null !== $prev_value && false !== $prev_value ) {
		if ( null !== $held ) {
			mrn_base_stack_bulk_acf_meta_flush();
		}
		return $check;
	}
	if ( null === $held && mrn_base_stack_bulk_acf_meta_stored_has( $post_id, $meta_key ) ) {
		return $check;
	}
	if ( $held ) {
		// An existing value: as core, unchanged means nothing to write.
		if ( 1 === count( $held ) && $held[0] === $value ) {
			return false;
		}
		// Core updates every row of the key in place.
		$state = mrn_base_stack_bulk_acf_meta_state();
		$rows  = count( $state['by_key'][ $meta_key ] );
		mrn_base_stack_bulk_acf_meta_drop( $meta_key );
		for ( $i = 0; $i < $rows; $i++ ) {
			mrn_base_stack_bulk_acf_meta_hold( $meta_key, $value );
		}
		return true;
	}
	// No value: update_metadata() hands the key to add_metadata(), which sanitizes again.
	$value           = sanitize_meta( $meta_key, $value, 'post', get_object_subtype( 'post', $post_id ) );
	$state           = &mrn_base_stack_bulk_acf_meta_state();
	$state['asking'] = true;
	$added           = apply_filters( 'add_post_metadata', null, $post_id, $meta_key, $value, false );
	$state['asking'] = false;
	if ( null !== $added ) {
		return $added;
	}
	mrn_base_stack_bulk_acf_meta_hold( $meta_key, $value );
	return true;
}
add_filter( 'update_post_metadata', 'mrn_base_stack_bulk_acf_meta_update', PHP_INT_MAX, 5 );

/**
 * Hold delete_metadata() of a whole key for the page.
 *
 * @param mixed  $check      Earlier filters' result.
 * @param int    $object_id  Object ID.
 * @param string $meta_key   Meta key.
 * @param mixed  $value      Only delete rows holding this value.
 * @param bool   $delete_all Delete the key for every object.
 * @return mixed
 */
function mrn_base_stack_bulk_acf_meta_delete( $check, $object_id, $meta_key, $value, $delete_all = false ) {
	if ( null !== $check || ! mrn_base_stack_bulk_acf_meta_holds( $object_id, $meta_key ) ) {
		return $check;
	}
	if ( $delete_all || ( '' !== $value && null !== $value && false !== $value ) ) {
		mrn_base_stack_bulk_acf_meta_flush();
		return $check;
	}
	$held   = mrn_base_stack_bulk_acf_meta_held( $meta_key );
	$exists = null === $held ? mrn_base_stack_bulk_acf_meta_stored_has( (int) $object_id, $meta_key ) : (bool) $held;
	mrn_base_stack_bulk_acf_meta_drop( $meta_key );
	$state                         = &mrn_base_stack_bulk_acf_meta_state();
	$state['deleted'][ $meta_key ] = true;
	return $exists;
}
add_filter( 'delete_post_metadata', 'mrn_base_stack_bulk_acf_meta_delete', PHP_INT_MAX, 5 );

/**
 * Answer reads of a held key from the held values.
 *
 * Returns what get_metadata_raw() would return after the writes. A read of
 * all keys writes what is held first.
 *
 * @param mixed  $value     Earlier filters' result.
 * @param int    $object_id Object ID.
 * @param string $meta_key  Meta key.
 * @param bool   $single    Whether one value is wanted.
 * @return mixed
 */
function mrn_base_stack_bulk_acf_meta_read( $value, $object_id, $meta_key = '', $single = false ) {
	$state = mrn_base_stack_bulk_acf_meta_state();
	if ( null !== $value || $state['post'] <= 0 || $state['flushing'] || (int) $object_id !== $state['post'] ) {
		return $value;
	}
	if ( ! is_string( $meta_key ) || '' === $meta_key ) {
		mrn_base_stack_bulk_acf_meta_flush();
		return $value;
	}
	$held = mrn_base_stack_bulk_acf_meta_held( $meta_key );
	if ( null === $held ) {
		return $value;
	}
	if ( ! $held ) {
		// No value: get_metadata() then returns its default.
		return $single ? '' : array();
	}
	// get_metadata_raw() returns the first entry of an array for a single read.
	return $held;
}
add_filter( 'get_post_metadata', 'mrn_base_stack_bulk_acf_meta_read', PHP_INT_MAX, 4 );

/**
 * Write the held deletes and inserts.
 *
 * @return void
 */
function mrn_base_stack_bulk_acf_meta_flush() {
	global $wpdb;
	$state = &mrn_base_stack_bulk_acf_meta_state();
	if ( $state['flushing'] || ( ! $state['deleted'] && ! $state['inserts'] ) ) {
		$state['deleted'] = array();
		$state['inserts'] = array();
		$state['by_key']  = array();
		return;
	}
	$post_id = $state['post'];
	$deleted = array_keys( $state['deleted'] );
	$inserts = array_values( $state['inserts'] );

	$state['deleted']  = array();
	$state['inserts']  = array();
	$state['by_key']   = array();
	$state['flushing'] = true;

	$table = $wpdb->postmeta;
	$ok    = false !== $wpdb->query( 'SAVEPOINT mrn_bulk_acf_meta' );
	foreach ( array_chunk( $deleted, 500 ) as $keys ) {
		if ( ! $ok ) {
			break;
		}
		$in = implode( ',', array_fill( 0, count( $keys ), '%s' ) );
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery,WordPress.DB.PreparedSQL.InterpolatedNotPrepared,WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare,WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- Table is $wpdb->postmeta; one placeholder per key.
		$ok = false !== $wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE post_id = %d AND meta_key IN ({$in})", array_merge( array( $post_id ), $keys ) ) );
	}
	$rows  = array();
	$bytes = 0;
	$last  = count( $inserts ) - 1;
	foreach ( $inserts as $index => $insert ) {
		if ( ! $ok ) {
			break;
		}
		$row    = $wpdb->prepare( '(%d, %s, %s)', $post_id, $insert[0], maybe_serialize( $insert[1] ) );
		$rows[] = $row;
		$bytes += strlen( $row );
		if ( $bytes >= 512000 || $last === $index ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery,WordPress.DB.PreparedSQL.NotPrepared,WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- Table is $wpdb->postmeta; rows prepared above.
			$ok    = false !== $wpdb->query( "INSERT INTO {$table} (post_id, meta_key, meta_value) VALUES " . implode( ',', $rows ) );
			$rows  = array();
			$bytes = 0;
		}
	}
	wp_cache_delete( $post_id, 'post_meta' );

	if ( $ok ) {
		$wpdb->query( 'RELEASE SAVEPOINT mrn_bulk_acf_meta' );
		$state['flushing'] = false;
		wp_cache_set_posts_last_changed();
		return;
	}

	// Undo what ran and make the same changes one by one, as before.
	$wpdb->query( 'ROLLBACK TO SAVEPOINT mrn_bulk_acf_meta' );
	foreach ( $deleted as $key ) {
		delete_metadata( 'post', $post_id, $key );
	}
	foreach ( $inserts as $insert ) {
		add_metadata( 'post', $post_id, $insert[0], wp_slash( $insert[1] ) );
	}
	$state['flushing'] = false;
}
