<?php
// phpcs:ignoreFile -- Standalone hook harness; real saves are covered on the local fixture.
/**
 * Guard when editor saves group their writes into one transaction.
 *
 * Run: php stack/themes/mrn-base-stack/tests/php/save-transaction.php
 *
 * @package mrn-base-stack
 */

class MRN_Test_DB {
	public $is_mysql = true;
	public $log      = array();
	public function query( $sql ) {
		$this->log[] = $sql;
		return 0;
	}
}
$GLOBALS['wpdb']             = new MRN_Test_DB();
$GLOBALS['mrn_test_enabled'] = true;
$GLOBALS['mrn_test_admin']   = true;
$GLOBALS['mrn_test_cleared'] = array();
$GLOBALS['mrn_test_hooks']   = array();

function add_action( $hook, $callback, $priority = 10, $accepted_args = 1 ) { $GLOBALS['mrn_test_hooks'][ $hook ][ $priority ] = $callback; }
function apply_filters( $hook, $value ) { return 'mrn_base_stack_save_transaction_enabled' === $hook ? $GLOBALS['mrn_test_enabled'] : $value; }
function is_admin() { return $GLOBALS['mrn_test_admin']; }
function wp_cache_delete( $id, $group ) {
	$GLOBALS['mrn_test_cleared'][] = $group . ':' . $id;
	unset( $GLOBALS['mrn_test_cache'][ $group . ':' . $id ] );
}
function wp_is_post_revision( $id ) { return 900 === (int) $id ? 42 : false; }
$GLOBALS['mrn_test_ext']    = false;
$GLOBALS['mrn_test_action'] = '';
$GLOBALS['mrn_test_cache']  = array();
function wp_using_ext_object_cache() { return $GLOBALS['mrn_test_ext']; }
function current_action() { return $GLOBALS['mrn_test_action']; }
function maybe_serialize( $value ) { return is_array( $value ) ? serialize( $value ) : $value; }
function wp_cache_get( $id, $group ) { return $GLOBALS['mrn_test_cache'][ $group . ':' . $id ] ?? false; }
function wp_cache_add( $id, $value, $group ) {
	if ( isset( $GLOBALS['mrn_test_cache'][ $group . ':' . $id ] ) ) {
		return false;
	}
	$GLOBALS['mrn_test_cache'][ $group . ':' . $id ] = $value;
	return true;
}

require dirname( __DIR__, 2 ) . '/inc/editor-save-transaction.php';

function mrn_txn_expect( $condition, $message ) {
	if ( ! $condition ) {
		throw new RuntimeException( $message );
	}
}
function mrn_txn_reset() {
	$GLOBALS['wpdb']->log        = array();
	$GLOBALS['mrn_test_cleared'] = array();
}
$hooks = $GLOBALS['mrn_test_hooks'];
mrn_txn_expect( 'mrn_base_stack_save_transaction_acf_begin' === $hooks['acf/save_post'][ PHP_INT_MIN ] && 'mrn_base_stack_save_transaction_acf_end' === $hooks['acf/save_post'][ PHP_INT_MAX ], 'The ACF group wraps every acf/save_post callback.' );
mrn_txn_expect( 'mrn_base_stack_save_transaction_revision_begin' === $hooks['_wp_put_post_revision'][ PHP_INT_MIN ] && 'mrn_base_stack_save_transaction_revision_end' === $hooks['_wp_put_post_revision'][ PHP_INT_MAX ], 'The revision group wraps every revision callback.' );
mrn_txn_expect( 'mrn_base_stack_save_transaction_abandon' === $hooks['shutdown'][ PHP_INT_MIN ], 'An unfinished group is rolled back first on shutdown.' );

// An editor save commits its values once and clears the post's metadata cache.
mrn_base_stack_save_transaction_acf_begin( '42' );
mrn_base_stack_save_transaction_acf_end( '42' );
mrn_txn_expect( array( 'START TRANSACTION', 'COMMIT' ) === $wpdb->log, 'An ACF save is one transaction.' );
mrn_txn_expect( array( 'post_meta:42' ) === $GLOBALS['mrn_test_cleared'], 'The post metadata cache is cleared after the commit.' );

// A revision copy commits once and clears both posts.
mrn_txn_reset();
mrn_base_stack_save_transaction_revision_begin( 900 );
mrn_base_stack_save_transaction_revision_end( 900 );
mrn_txn_expect( array( 'START TRANSACTION', 'COMMIT' ) === $wpdb->log, 'A revision copy is one transaction.' );
mrn_txn_expect( array( 'post_meta:900', 'post_meta:42' ) === $GLOBALS['mrn_test_cleared'], 'Revision and parent caches are cleared.' );

// A save for another post inside an open group joins it; only the opener commits.
mrn_txn_reset();
mrn_base_stack_save_transaction_acf_begin( 42 );
mrn_base_stack_save_transaction_acf_begin( 43 );
mrn_base_stack_save_transaction_acf_end( 43 );
mrn_txn_expect( array( 'START TRANSACTION' ) === $wpdb->log, 'A nested save does not commit the outer group.' );
mrn_base_stack_save_transaction_acf_end( 42 );
mrn_txn_expect( array( 'START TRANSACTION', 'COMMIT' ) === $wpdb->log, 'The outer group commits once.' );

// A request that ends inside a group rolls it back.
mrn_txn_reset();
mrn_base_stack_save_transaction_acf_begin( 42 );
mrn_base_stack_save_transaction_abandon();
mrn_txn_expect( array( 'START TRANSACTION', 'ROLLBACK' ) === $wpdb->log, 'An unfinished group is rolled back.' );
mrn_txn_expect( array( 'post_meta:42' ) === $GLOBALS['mrn_test_cleared'], 'The cache is cleared after a rollback.' );
mrn_base_stack_save_transaction_abandon();
mrn_txn_expect( 2 === count( $wpdb->log ), 'Nothing is left open after a rollback.' );

// Nothing changes when off, outside admin, for options pages or for non-revisions.
mrn_txn_reset();
$GLOBALS['mrn_test_enabled'] = false;
mrn_base_stack_save_transaction_acf_begin( 42 );
$GLOBALS['mrn_test_enabled'] = true;
$GLOBALS['mrn_test_admin']   = false;
mrn_base_stack_save_transaction_acf_begin( 42 );
$GLOBALS['mrn_test_admin'] = true;
mrn_base_stack_save_transaction_acf_begin( 'options' );
mrn_base_stack_save_transaction_acf_begin( 'user_1' );
mrn_base_stack_save_transaction_revision_begin( 42 );
$wpdb->is_mysql = false;
mrn_base_stack_save_transaction_acf_begin( 42 );
mrn_txn_expect( array() === $wpdb->log, 'No transaction is opened when the group does not apply.' );

// Inside an ACF group, each write updates the post's runtime cache instead of forcing a reload.
$wpdb->is_mysql = true;
function mrn_txn_write( $before, $after, $first, $object_id, $key, $value ) {
	$GLOBALS['mrn_test_action'] = $before;
	if ( 'add_post_meta' === $before ) {
		mrn_base_stack_save_transaction_note_cache( $object_id, $key );
	} else {
		mrn_base_stack_save_transaction_note_cache( $first, $object_id, $key );
	}
	unset( $GLOBALS['mrn_test_cache'][ 'post_meta:' . $object_id ] ); // Core clears the cache after the write.
	$GLOBALS['mrn_test_action'] = $after;
	mrn_base_stack_save_transaction_apply_cache( $first, $object_id, $key, $value );
	return $GLOBALS['mrn_test_cache'][ 'post_meta:' . $object_id ] ?? false;
}
$hooks = $GLOBALS['mrn_test_hooks'];
foreach ( array( 'add_post_meta', 'update_post_meta', 'delete_post_meta' ) as $hook ) {
	mrn_txn_expect( 'mrn_base_stack_save_transaction_note_cache' === $hooks[ $hook ][ PHP_INT_MAX ], "The cache is noted last before {$hook}." );
}
foreach ( array( 'added_post_meta', 'updated_post_meta', 'deleted_post_meta' ) as $hook ) {
	mrn_txn_expect( 'mrn_base_stack_save_transaction_apply_cache' === $hooks[ $hook ][ PHP_INT_MIN ], "The cache is applied first after {$hook}." );
}
$seed = array( 'one' => array( 'a' ), 'two' => array( 'b', 'c' ), 'gone' => array( 'x' ) );
mrn_txn_reset();
$GLOBALS['mrn_test_cache'] = array( 'post_meta:42' => $seed, 'post_meta:43' => $seed );
mrn_base_stack_save_transaction_acf_begin( 42 );
$cache = mrn_txn_write( 'add_post_meta', 'added_post_meta', 7, 42, 'new', array( 1, 2 ) );
mrn_txn_expect( array( serialize( array( 1, 2 ) ) ) === $cache['new'] && $seed['one'] === $cache['one'], 'An added value is appended to the kept cache.' );
$cache = mrn_txn_write( 'update_post_meta', 'updated_post_meta', 8, 42, 'one', 5 );
mrn_txn_expect( array( '5' ) === $cache['one'], 'An updated single value replaces the cached one as a string.' );
mrn_txn_expect( false === mrn_txn_write( 'update_post_meta', 'updated_post_meta', 9, 42, 'two', 'z' ), 'A key holding several values is left for a reload.' );
$GLOBALS['mrn_test_cache']['post_meta:42'] = $seed;
$cache = mrn_txn_write( 'delete_post_meta', 'deleted_post_meta', array( 10 ), 42, 'gone', '' );
mrn_txn_expect( is_array( $cache ) && ! isset( $cache['gone'] ) && $seed['one'] === $cache['one'], 'A deleted key is removed from the kept cache.' );
mrn_txn_expect( false === mrn_txn_write( 'delete_post_meta', 'deleted_post_meta', array( 10, 11 ), 42, 'one', '' ), 'A delete that does not match the cached values is left for a reload.' );
mrn_txn_expect( false === mrn_txn_write( 'update_post_meta', 'updated_post_meta', 12, 43, 'one', 'q' ), 'Other posts keep core behaviour.' );
mrn_base_stack_save_transaction_acf_end( 42 );
$GLOBALS['mrn_test_cache']['post_meta:42'] = $seed;
mrn_txn_expect( false === mrn_txn_write( 'update_post_meta', 'updated_post_meta', 8, 42, 'one', 6 ), 'Nothing is kept after the group closes.' );

// A revision copy keeps the new revision's cache, so each copied value does not reload every earlier one.
mrn_txn_reset();
$GLOBALS['mrn_test_cache'] = array( 'post_meta:900' => array(), 'post_meta:42' => $seed );
mrn_base_stack_save_transaction_revision_begin( 900 );
mrn_txn_write( 'add_post_meta', 'added_post_meta', 20, 900, 'one', 'a' );
$cache = mrn_txn_write( 'add_post_meta', 'added_post_meta', 21, 900, 'two', array( 3 ) );
mrn_txn_expect( array( 'one' => array( 'a' ), 'two' => array( serialize( array( 3 ) ) ) ) === $cache, 'Copied values are appended to the kept revision cache.' );
mrn_txn_expect( false === mrn_txn_write( 'update_post_meta', 'updated_post_meta', 8, 42, 'one', 'p' ), 'The parent keeps core behaviour during a revision copy.' );
mrn_base_stack_save_transaction_revision_end( 900 );
$GLOBALS['mrn_test_cache']['post_meta:900'] = array();
mrn_txn_expect( false === mrn_txn_write( 'add_post_meta', 'added_post_meta', 22, 900, 'three', 'c' ), 'Nothing is kept after the revision group closes.' );

// Persistent object caches are left alone.
$GLOBALS['mrn_test_ext']                    = true;
$GLOBALS['mrn_test_cache']['post_meta:42']  = $seed;
mrn_base_stack_save_transaction_acf_begin( 42 );
mrn_txn_expect( false === mrn_txn_write( 'update_post_meta', 'updated_post_meta', 8, 42, 'one', 6 ), 'A persistent cache is not kept.' );
mrn_base_stack_save_transaction_acf_end( 42 );
$GLOBALS['mrn_test_cache']['post_meta:900'] = array();
mrn_base_stack_save_transaction_revision_begin( 900 );
mrn_txn_expect( false === mrn_txn_write( 'add_post_meta', 'added_post_meta', 23, 900, 'one', 'a' ), 'A persistent cache is not kept for a revision copy.' );
mrn_base_stack_save_transaction_revision_end( 900 );

// Deleting a revision pruned past the limit commits its values' deletion once.
$hooks = $GLOBALS['mrn_test_hooks'];
mrn_txn_expect( 'mrn_base_stack_save_transaction_delete_begin' === $hooks['before_delete_post'][ PHP_INT_MIN ] && 'mrn_base_stack_save_transaction_delete_end' === $hooks['delete_post'][ PHP_INT_MAX ], 'The delete group wraps the removal of a revision\'s values.' );
$GLOBALS['mrn_test_ext'] = false;
$revision                = (object) array( 'post_type' => 'revision' );
mrn_txn_reset();
mrn_base_stack_save_transaction_delete_begin( 900, $revision );
mrn_base_stack_save_transaction_delete_end( 900 );
mrn_txn_expect( array( 'START TRANSACTION', 'COMMIT' ) === $wpdb->log, 'A revision deletion is one transaction.' );
mrn_txn_expect( array( 'post_meta:900' ) === $GLOBALS['mrn_test_cleared'], 'The deleted revision\'s cache is cleared.' );

// Other posts, and revisions when the group does not apply, are deleted as before.
mrn_txn_reset();
mrn_base_stack_save_transaction_delete_begin( 42, (object) array( 'post_type' => 'page' ) );
mrn_base_stack_save_transaction_delete_begin( 900 );
$GLOBALS['mrn_test_enabled'] = false;
mrn_base_stack_save_transaction_delete_begin( 900, $revision );
$GLOBALS['mrn_test_enabled'] = true;
$GLOBALS['mrn_test_admin']   = false;
mrn_base_stack_save_transaction_delete_begin( 900, $revision );
$GLOBALS['mrn_test_admin'] = true;
mrn_base_stack_save_transaction_delete_end( 900 );
mrn_txn_expect( array() === $wpdb->log, 'No transaction is opened for other deletions.' );

// A revision deleted inside an open group joins it; the group's opener commits.
mrn_txn_reset();
mrn_base_stack_save_transaction_acf_begin( 42 );
mrn_base_stack_save_transaction_delete_begin( 900, $revision );
mrn_base_stack_save_transaction_delete_end( 900 );
mrn_txn_expect( array( 'START TRANSACTION' ) === $wpdb->log, 'A nested deletion does not commit the outer group.' );
mrn_base_stack_save_transaction_acf_end( 42 );
mrn_txn_expect( array( 'START TRANSACTION', 'COMMIT' ) === $wpdb->log, 'The outer group commits once.' );

// A request that ends during a revision deletion rolls it back, leaving the revision whole.
mrn_txn_reset();
mrn_base_stack_save_transaction_delete_begin( 900, $revision );
mrn_base_stack_save_transaction_abandon();
mrn_txn_expect( array( 'START TRANSACTION', 'ROLLBACK' ) === $wpdb->log, 'An unfinished revision deletion is rolled back.' );

echo "save transaction: ok\n";
