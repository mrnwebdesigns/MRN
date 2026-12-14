<?php
/**
 * Write each editor save's field values in one database transaction.
 *
 * Opt-in (MRN_EDITOR_SAVE_TRANSACTION or the
 * mrn_base_stack_save_transaction_enabled filter). ACF writes every submitted
 * value, and copies every value into a new revision, one statement at a time.
 * With autocommit each statement waits for its own durable commit, which is
 * most of a large save's time. Grouping one ACF save, one revision copy, and
 * the deletion of a revision pruned past the revision limit, into a
 * transaction commits once. Every WordPress, ACF and plugin hook still runs as
 * before.
 *
 * If the request ends before a group finishes, the group is rolled back, so a
 * half-written builder never lands. After every commit or rollback the post's
 * metadata cache is cleared, so a persistent object cache cannot keep values
 * another request read while the transaction was open.
 *
 * While a group is open, the written post's runtime metadata cache (the page
 * for an ACF save, the new revision for a revision copy) is updated with each
 * write instead of being reloaded from the database before the next one.
 *
 * @package mrn-base-stack
 */

/**
 * Whether editor saves may group their writes on this request.
 *
 * @return bool
 */
function mrn_base_stack_save_transaction_enabled() {
	global $wpdb;
	$enabled = defined( 'MRN_EDITOR_SAVE_TRANSACTION' ) && true === MRN_EDITOR_SAVE_TRANSACTION;
	return is_admin() && isset( $wpdb ) && ! empty( $wpdb->is_mysql ) && (bool) apply_filters( 'mrn_base_stack_save_transaction_enabled', $enabled );
}

/**
 * The open group, if any.
 *
 * @return array{label: string|null, posts: array<int, int>, keep: int, pending: array<string, mixed>}
 */
function &mrn_base_stack_save_transaction_state() {
	static $state = array(
		'label'   => null,
		'posts'   => array(),
		'keep'    => 0,
		'pending' => array(),
	);
	return $state;
}

/**
 * Open a group unless one is already open.
 *
 * @param string          $label    Group name.
 * @param array<int, int> $post_ids Posts whose metadata the group writes.
 * @return bool Whether this call opened the group.
 */
function mrn_base_stack_save_transaction_begin( $label, array $post_ids ) {
	global $wpdb;
	$state = &mrn_base_stack_save_transaction_state();
	if ( null !== $state['label'] || false === $wpdb->query( 'START TRANSACTION' ) ) {
		return false;
	}
	$state['label'] = $label;
	$state['posts'] = array_map( 'intval', $post_ids );
	// A fatal error or exit can skip the shutdown action; roll back when the script ends.
	static $registered = false;
	if ( ! $registered ) {
		register_shutdown_function( 'mrn_base_stack_save_transaction_abandon' );
		$registered = true;
	}
	return true;
}

/**
 * Close the named group.
 *
 * @param string $label  Group name.
 * @param bool   $commit Commit, or roll back.
 * @return void
 */
function mrn_base_stack_save_transaction_end( $label, $commit = true ) {
	global $wpdb;
	$state = &mrn_base_stack_save_transaction_state();
	if ( null === $state['label'] || $label !== $state['label'] ) {
		return;
	}
	$posts            = $state['posts'];
	$state['label']   = null;
	$state['posts']   = array();
	$state['keep']    = 0;
	$state['pending'] = array();
	if ( $commit ) {
		$wpdb->query( 'COMMIT' );
	} else {
		$wpdb->query( 'ROLLBACK' );
	}
	foreach ( $posts as $post_id ) {
		wp_cache_delete( $post_id, 'post_meta' );
	}
}

/**
 * Roll back a group the request did not finish.
 *
 * Runs first on shutdown, so other shutdown work is not part of the group.
 *
 * @return void
 */
function mrn_base_stack_save_transaction_abandon() {
	$state = &mrn_base_stack_save_transaction_state();
	if ( null !== $state['label'] ) {
		mrn_base_stack_save_transaction_end( $state['label'], false );
	}
}
add_action( 'shutdown', 'mrn_base_stack_save_transaction_abandon', PHP_INT_MIN );

/**
 * Open a group before ACF writes a post's values.
 *
 * @param mixed $post_id ACF post ID.
 * @return void
 */
function mrn_base_stack_save_transaction_acf_begin( $post_id ) {
	if ( ! is_numeric( $post_id ) || (int) $post_id <= 0 || ! mrn_base_stack_save_transaction_enabled() ) {
		return;
	}
	if ( mrn_base_stack_save_transaction_begin( 'acf:' . (int) $post_id, array( (int) $post_id ) ) && ! wp_using_ext_object_cache() ) {
		$state         = &mrn_base_stack_save_transaction_state();
		$state['keep'] = (int) $post_id;
	}
}
add_action( 'acf/save_post', 'mrn_base_stack_save_transaction_acf_begin', PHP_INT_MIN );

/**
 * Commit the group after every acf/save_post callback ran.
 *
 * @param mixed $post_id ACF post ID.
 * @return void
 */
function mrn_base_stack_save_transaction_acf_end( $post_id ) {
	if ( is_numeric( $post_id ) ) {
		mrn_base_stack_save_transaction_end( 'acf:' . (int) $post_id );
	}
}
add_action( 'acf/save_post', 'mrn_base_stack_save_transaction_acf_end', PHP_INT_MAX );

/**
 * Open a group before values are copied into a new revision.
 *
 * @param int $revision_id New revision ID.
 * @return void
 */
function mrn_base_stack_save_transaction_revision_begin( $revision_id ) {
	$parent = wp_is_post_revision( $revision_id );
	if ( ! $parent || ! mrn_base_stack_save_transaction_enabled() ) {
		return;
	}
	// The copy writes the revision's values one by one, so keep the revision's cache.
	if ( mrn_base_stack_save_transaction_begin( 'revision:' . (int) $revision_id, array( (int) $revision_id, (int) $parent ) ) && ! wp_using_ext_object_cache() ) {
		$state         = &mrn_base_stack_save_transaction_state();
		$state['keep'] = (int) $revision_id;
	}
}
add_action( '_wp_put_post_revision', 'mrn_base_stack_save_transaction_revision_begin', PHP_INT_MIN );

/**
 * Commit the revision group after every _wp_put_post_revision callback ran.
 *
 * @param int $revision_id New revision ID.
 * @return void
 */
function mrn_base_stack_save_transaction_revision_end( $revision_id ) {
	mrn_base_stack_save_transaction_end( 'revision:' . (int) $revision_id );
}
add_action( '_wp_put_post_revision', 'mrn_base_stack_save_transaction_revision_end', PHP_INT_MAX );

/**
 * Open a group before a revision and its values are deleted.
 *
 * Saving a page at its revision limit deletes the oldest revision, and core
 * deletes that revision's values one statement at a time.
 *
 * @param int          $post_id Post being deleted.
 * @param WP_Post|null $post    Post object.
 * @return void
 */
function mrn_base_stack_save_transaction_delete_begin( $post_id, $post = null ) {
	if ( ! is_object( $post ) || ! isset( $post->post_type ) || 'revision' !== $post->post_type || ! mrn_base_stack_save_transaction_enabled() ) {
		return;
	}
	mrn_base_stack_save_transaction_begin( 'delete:' . (int) $post_id, array( (int) $post_id ) );
}
add_action( 'before_delete_post', 'mrn_base_stack_save_transaction_delete_begin', PHP_INT_MIN, 2 );

/**
 * Commit the delete group once the revision's values are gone.
 *
 * delete_post runs after core removes the values and before it removes the
 * post row, which can return early.
 *
 * @param int $post_id Post being deleted.
 * @return void
 */
function mrn_base_stack_save_transaction_delete_end( $post_id ) {
	mrn_base_stack_save_transaction_end( 'delete:' . (int) $post_id );
}
add_action( 'delete_post', 'mrn_base_stack_save_transaction_delete_end', PHP_INT_MAX );

/**
 * Note the post's metadata cache just before the group writes one key.
 *
 * Every metadata write clears the post's whole cache, so the next write's
 * existing-value check reloads every value of the page. Inside the group this
 * request is the only writer, so the cache seen before a write plus that write
 * is current. Only the runtime cache is kept; persistent caches are left alone.
 *
 * @param mixed  $first     Meta ID(s), or the object ID for add_post_meta.
 * @param mixed  $object_id Object ID, or the meta key for add_post_meta.
 * @param string $meta_key  Meta key (update/delete).
 * @return void
 */
function mrn_base_stack_save_transaction_note_cache( $first, $object_id, $meta_key = '' ) {
	$state = &mrn_base_stack_save_transaction_state();
	if ( 'add_post_meta' === current_action() ) {
		$meta_key  = $object_id;
		$object_id = $first;
	}
	if ( $state['keep'] && (int) $object_id === $state['keep'] && is_string( $meta_key ) ) {
		$state['pending'][ $meta_key ] = wp_cache_get( $state['keep'], 'post_meta' );
	}
}
add_action( 'add_post_meta', 'mrn_base_stack_save_transaction_note_cache', PHP_INT_MAX, 2 );
add_action( 'update_post_meta', 'mrn_base_stack_save_transaction_note_cache', PHP_INT_MAX, 3 );
add_action( 'delete_post_meta', 'mrn_base_stack_save_transaction_note_cache', PHP_INT_MAX, 3 );

/**
 * Put the noted cache back with the write applied.
 *
 * Runs first after core clears the cache. A key holding several values is
 * left cleared, so the next read reloads it from the database.
 *
 * @param mixed  $meta_ids  Meta ID(s).
 * @param int    $object_id Object ID.
 * @param string $meta_key  Meta key.
 * @param mixed  $value     Written value, unserialized.
 * @return void
 */
function mrn_base_stack_save_transaction_apply_cache( $meta_ids, $object_id, $meta_key, $value ) {
	$state = &mrn_base_stack_save_transaction_state();
	if ( ! $state['keep'] || (int) $object_id !== $state['keep'] || ! is_string( $meta_key ) || ! array_key_exists( $meta_key, $state['pending'] ) ) {
		return;
	}
	$cache = $state['pending'][ $meta_key ];
	unset( $state['pending'][ $meta_key ] );
	if ( ! is_array( $cache ) ) {
		return;
	}
	$stored = maybe_serialize( $value );
	// Native SQL metadata reads return scalar strings, or SQL NULL.
	$stored = null === $stored ? null : (string) $stored;
	$count  = isset( $cache[ $meta_key ] ) ? count( (array) $cache[ $meta_key ] ) : 0;
	switch ( current_action() ) {
		case 'added_post_meta':
			$cache[ $meta_key ][] = $stored;
			break;
		case 'updated_post_meta':
			if ( 1 !== $count ) {
				return;
			}
			$cache[ $meta_key ] = array( $stored );
			break;
		case 'deleted_post_meta':
			if ( count( (array) $meta_ids ) !== $count ) {
				return;
			}
			unset( $cache[ $meta_key ] );
			break;
		default:
			return;
	}
	// Do not replace a cache another callback already rebuilt.
	wp_cache_add( $state['keep'], $cache, 'post_meta' );
}
add_action( 'added_post_meta', 'mrn_base_stack_save_transaction_apply_cache', PHP_INT_MIN, 4 );
add_action( 'updated_post_meta', 'mrn_base_stack_save_transaction_apply_cache', PHP_INT_MIN, 4 );
add_action( 'deleted_post_meta', 'mrn_base_stack_save_transaction_apply_cache', PHP_INT_MIN, 4 );
