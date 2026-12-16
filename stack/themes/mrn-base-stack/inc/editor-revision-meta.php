<?php
/**
 * Copy a page's field values into a new revision, and delete a pruned
 * revision's values, with a few statements instead of one per value.
 *
 * Runs while editor save transactions are on (MRN_EDITOR_SAVE_TRANSACTION);
 * the mrn_base_stack_bulk_revision_meta_enabled filter turns it off. A builder
 * page holds thousands of values. ACF copies each one into the new revision
 * with update_metadata(), which looks the key up and inserts it, and core
 * deletes the oldest revision's values one row at a time; plugins that watch
 * metadata (MainWP Child's change log) add a lookup per row. On a server where
 * each query costs a fraction of a millisecond that is most of a changed save.
 *
 * The copy stores exactly what ACF's copy stores: acf_get_meta() of the page,
 * each value sanitized and serialized as update_metadata() would, and every
 * add_post_metadata / update_post_metadata short-circuit filter is still asked
 * per key. Keys the revision already holds, and keys core copies itself
 * (wp_post_revision_meta_keys()), keep the per-key path. The per-row
 * add_post_meta / added_post_meta and delete_post_meta / deleted_post_meta
 * actions do not fire for revision values; the revision's metadata cache and
 * the posts last-changed time are updated once instead.
 *
 * @package mrn-base-stack
 */

/**
 * Whether revision values are copied and deleted in bulk on this request.
 *
 * @return bool
 */
function mrn_base_stack_bulk_revision_meta_enabled() {
	return function_exists( 'mrn_base_stack_save_transaction_enabled' ) && mrn_base_stack_save_transaction_enabled()
		&& (bool) apply_filters( 'mrn_base_stack_bulk_revision_meta_enabled', true );
}

/**
 * The revision whose values this request copied in bulk, if any.
 *
 * @param int|null $set Revision ID to record, 0 to clear, null to read.
 * @return int
 */
function mrn_base_stack_bulk_revision_meta_copied( $set = null ) {
	static $copied = 0;
	if ( null !== $set ) {
		$copied = (int) $set;
	}
	return $copied;
}

/**
 * Copy the page's ACF values into the new revision before ACF does.
 *
 * Mirrors acf_revisions::maybe_save_revision(): only after acf/save_post ran,
 * not for a Classic Editor autosave that carries its own values, and only for
 * the page's latest revision. Anything else is left to ACF.
 *
 * @param int $revision_id New revision ID.
 * @param int $post_id     Page the revision belongs to.
 * @return void
 */
function mrn_base_stack_bulk_revision_meta_copy( $revision_id, $post_id = 0 ) {
	global $wpdb;
	$revision_id = (int) $revision_id;
	$post_id     = (int) $post_id;
	mrn_base_stack_bulk_revision_meta_copied( 0 );
	if ( $revision_id <= 0 || $post_id <= 0 || (int) wp_is_post_revision( $revision_id ) !== $post_id || ! mrn_base_stack_bulk_revision_meta_enabled()
		|| ! function_exists( 'acf_get_meta' ) || ! function_exists( 'acf_get_post_latest_revision' ) || ! did_action( 'acf/save_post' ) ) {
		return;
	}
	if ( apply_filters( 'acf/revisions/skip_legacy_metabox_handling', false ) ) { // phpcs:ignore WordPress.NamingConventions.ValidHookName.UseUnderscores -- ACF's hook.
		return;
	}
	// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Read-only check mirroring ACF; the save itself was verified by core.
	if ( ! empty( $_POST['_acf_changed'] ) && wp_is_post_autosave( $revision_id ) ) {
		return;
	}
	$latest = acf_get_post_latest_revision( $post_id );
	if ( ! $latest || (int) $latest->ID !== $revision_id ) {
		return;
	}

	$meta = acf_get_meta( $post_id );
	if ( ! is_array( $meta ) || ! $meta ) {
		return;
	}
	$table    = $wpdb->postmeta;
	$existing = array_flip( (array) $wpdb->get_col( $wpdb->prepare( "SELECT DISTINCT meta_key FROM {$table} WHERE post_id = %d", $revision_id ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery,WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- One read of the new revision's keys.
	$core     = function_exists( 'wp_post_revision_meta_keys' ) ? array_flip( (array) wp_post_revision_meta_keys( get_post_type( $post_id ) ) ) : array();
	$subtype  = get_object_subtype( 'post', $revision_id );
	$single   = array();
	$rows     = array();

	foreach ( $meta as $name => $value ) {
		$name = (string) $name;
		if ( '' === $name || isset( $existing[ $name ] ) || isset( $core[ $name ] ) ) {
			$single[ $name ] = $value;
			continue;
		}
		// As update_metadata() for a key the revision lacks: sanitize and ask its
		// filter, then add_metadata() sanitizes the same value again and asks its own.
		if ( null !== apply_filters( 'update_post_metadata', null, $revision_id, $name, sanitize_meta( $name, $value, 'post', $subtype ), '' ) ) {
			continue;
		}
		$stored = sanitize_meta( $name, $value, 'post', $subtype );
		if ( null !== apply_filters( 'add_post_metadata', null, $revision_id, $name, $stored, false ) ) {
			continue;
		}
		$rows[] = $wpdb->prepare( '(%d, %s, %s)', $revision_id, $name, maybe_serialize( $stored ) );
	}

	$sql_rows = array();
	$bytes    = 0;
	$ok       = true;
	foreach ( $rows as $index => $row ) {
		$sql_rows[] = $row;
		$bytes     += strlen( $row );
		if ( $bytes >= 512000 || count( $rows ) - 1 === $index ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery,WordPress.DB.PreparedSQL.NotPrepared,WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- Table is $wpdb->postmeta; rows prepared above.
			if ( false === $wpdb->query( "INSERT INTO {$table} (post_id, meta_key, meta_value) VALUES " . implode( ',', $sql_rows ) ) ) {
				$ok = false;
				break;
			}
			$sql_rows = array();
			$bytes    = 0;
		}
	}
	wp_cache_delete( $revision_id, 'post_meta' );
	if ( ! $ok ) {
		// ACF's own copy finishes the job: values already inserted read as unchanged.
		return;
	}
	if ( $rows ) {
		wp_cache_set_posts_last_changed();
	}
	if ( $single && function_exists( 'acf_get_meta_instance' ) ) {
		$instance = acf_get_meta_instance( 'post' );
		if ( $instance ) {
			$instance->update_meta( $revision_id, $single );
		}
	}
	mrn_base_stack_bulk_revision_meta_copied( $revision_id );
}
// After the save transaction opens (PHP_INT_MIN), before ACF's copy (10).
add_action( '_wp_put_post_revision', 'mrn_base_stack_bulk_revision_meta_copy', 9, 2 );

/**
 * Tell ACF the revision copy is done.
 *
 * @param bool $skip Whether ACF skips its revision copy.
 * @return bool
 */
function mrn_base_stack_bulk_revision_meta_skip_acf( $skip ) {
	return $skip || ( mrn_base_stack_bulk_revision_meta_copied() > 0 && doing_action( '_wp_put_post_revision' ) );
}
add_filter( 'acf/revisions/skip_legacy_metabox_handling', 'mrn_base_stack_bulk_revision_meta_skip_acf', PHP_INT_MAX );

/**
 * Forget the copied revision once every _wp_put_post_revision callback ran.
 *
 * @return void
 */
function mrn_base_stack_bulk_revision_meta_copy_done() {
	mrn_base_stack_bulk_revision_meta_copied( 0 );
}
// Before the save transaction commits (PHP_INT_MAX).
add_action( '_wp_put_post_revision', 'mrn_base_stack_bulk_revision_meta_copy_done', PHP_INT_MAX - 1 );

/**
 * Delete a revision's values with one statement before core deletes them one by one.
 *
 * Runs last on before_delete_post, so other callbacks still read the values;
 * core's own per-row loop then finds none.
 *
 * @param int          $post_id Post being deleted.
 * @param WP_Post|null $post    Post object.
 * @return void
 */
function mrn_base_stack_bulk_revision_meta_delete( $post_id, $post = null ) {
	global $wpdb;
	if ( ! is_object( $post ) || ! isset( $post->post_type ) || 'revision' !== $post->post_type || (int) $post_id <= 0 || ! mrn_base_stack_bulk_revision_meta_enabled() ) {
		return;
	}
	$deleted = $wpdb->delete( $wpdb->postmeta, array( 'post_id' => (int) $post_id ), array( '%d' ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery,WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- One statement replaces core's per-row deletes.
	wp_cache_delete( (int) $post_id, 'post_meta' );
	if ( $deleted ) {
		wp_cache_set_posts_last_changed();
	}
}
add_action( 'before_delete_post', 'mrn_base_stack_bulk_revision_meta_delete', PHP_INT_MAX, 2 );
