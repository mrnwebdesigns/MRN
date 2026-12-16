<?php
// phpcs:ignoreFile -- Standalone hook harness; real saves are covered on the local fixture.
/**
 * Guard the bulk copy and delete of revision values.
 *
 * Run: php stack/themes/mrn-base-stack/tests/php/revision-meta-bulk.php
 *
 * @package mrn-base-stack
 */

class MRN_Test_DB {
	public $postmeta = 'wp_postmeta';
	public $log      = array();
	public $keys     = array();
	public $fail     = false;
	public function prepare( $sql, ...$args ) {
		foreach ( $args as $arg ) {
			$sql = preg_replace( '/%[ds]/', is_int( $arg ) ? (string) $arg : "'" . addslashes( $arg ) . "'", $sql, 1 );
		}
		return $sql;
	}
	public function get_col( $sql ) {
		$this->log[] = $sql;
		return $this->keys;
	}
	public function query( $sql ) {
		$this->log[] = $sql;
		return $this->fail ? false : 1;
	}
	public function delete( $table, $where, $format ) {
		$this->log[] = "DELETE {$table} post_id=" . $where['post_id'];
		return 3;
	}
}
$GLOBALS['wpdb'] = new MRN_Test_DB();
$GLOBALS['t']    = array(
	'enabled'   => true,
	'bulk'      => true,
	'acf_saved' => 1,
	'latest'    => 900,
	'autosave'  => false,
	'meta'      => array( 'title' => "It's", '_title' => 'field_a', 'rows' => array( 'x', 'y' ), '_rows' => 'field_b', 'footnotes' => 'f' ),
	'short'     => array(),
	'cleared'   => array(),
	'changed'   => 0,
	'single'    => array(),
	'action'    => '',
	'hooks'     => array(),
	'skip'      => false,
);

function add_action( $hook, $callback, $priority = 10, $args = 1 ) { $GLOBALS['t']['hooks'][ $hook ][ $priority ] = $callback; }
function add_filter( $hook, $callback, $priority = 10, $args = 1 ) { add_action( $hook, $callback, $priority, $args ); }
function apply_filters( $hook, $value, ...$args ) {
	if ( 'mrn_base_stack_bulk_revision_meta_enabled' === $hook ) {
		return $GLOBALS['t']['bulk'];
	}
	if ( 'acf/revisions/skip_legacy_metabox_handling' === $hook ) {
		return $GLOBALS['t']['skip'];
	}
	if ( in_array( $hook, array( 'update_post_metadata', 'add_post_metadata' ), true ) ) {
		return $GLOBALS['t']['short'][ $hook ][ $args[1] ] ?? $value;
	}
	return $value;
}
function mrn_base_stack_save_transaction_enabled() { return $GLOBALS['t']['enabled']; }
function wp_is_post_revision( $id ) { return 900 === (int) $id || 901 === (int) $id ? 42 : false; }
function wp_is_post_autosave( $id ) { return $GLOBALS['t']['autosave']; }
function did_action( $hook ) { return 'acf/save_post' === $hook ? $GLOBALS['t']['acf_saved'] : 0; }
function doing_action( $hook ) { return $hook === $GLOBALS['t']['action']; }
function acf_get_meta( $id ) { return 42 === $id ? $GLOBALS['t']['meta'] : array(); }
function acf_get_post_latest_revision( $id ) { return (object) array( 'ID' => $GLOBALS['t']['latest'] ); }
function wp_post_revision_meta_keys( $type ) { return array( '_acf_changed', 'footnotes' ); }
function get_post_type( $id ) { return 'page'; }
function get_object_subtype( $type, $id ) { return 'revision'; }
function sanitize_meta( $key, $value, $type, $subtype = '' ) { return 'title' === $key ? strtoupper( $value ) : $value; }
function maybe_serialize( $value ) { return is_array( $value ) ? serialize( $value ) : $value; }
function wp_cache_delete( $id, $group ) { $GLOBALS['t']['cleared'][] = $group . ':' . $id; }
function wp_cache_set_posts_last_changed() { $GLOBALS['t']['changed']++; }
class MRN_Test_Meta_Instance {
	public function update_meta( $id, array $meta ) { $GLOBALS['t']['single'][ $id ] = $meta; }
}
function acf_get_meta_instance( $type ) { return new MRN_Test_Meta_Instance(); }

require dirname( __DIR__, 2 ) . '/inc/editor-revision-meta.php';

function mrn_rev_expect( $condition, $message ) {
	if ( ! $condition ) {
		throw new RuntimeException( $message );
	}
}
function mrn_rev_reset() {
	$GLOBALS['wpdb']->log  = array();
	$GLOBALS['wpdb']->keys = array();
	$GLOBALS['wpdb']->fail = false;
	$GLOBALS['t']          = array_merge(
		$GLOBALS['t'],
		array( 'enabled' => true, 'bulk' => true, 'acf_saved' => 1, 'latest' => 900, 'autosave' => false, 'short' => array(), 'cleared' => array(), 'changed' => 0, 'single' => array(), 'skip' => false )
	);
	mrn_base_stack_bulk_revision_meta_copied( 0 );
}
function mrn_rev_inserts() {
	return array_values( array_filter( $GLOBALS['wpdb']->log, function ( $sql ) { return 0 === strpos( $sql, 'INSERT' ); } ) );
}
function mrn_rev_copy( $revision = 900 ) {
	$GLOBALS['t']['action'] = '_wp_put_post_revision';
	mrn_base_stack_bulk_revision_meta_copy( $revision, 42 );
}

$hooks = $GLOBALS['t']['hooks'];
mrn_rev_expect( 'mrn_base_stack_bulk_revision_meta_copy' === $hooks['_wp_put_post_revision'][9], 'The bulk copy runs before ACF (10).' );
mrn_rev_expect( 'mrn_base_stack_bulk_revision_meta_copy_done' === $hooks['_wp_put_post_revision'][ PHP_INT_MAX - 1 ], 'The copy flag clears before the save transaction commits.' );
mrn_rev_expect( 'mrn_base_stack_bulk_revision_meta_delete' === $hooks['before_delete_post'][ PHP_INT_MAX ], 'The bulk delete runs last on before_delete_post.' );
mrn_rev_expect( 'mrn_base_stack_bulk_revision_meta_skip_acf' === $hooks['acf/revisions/skip_legacy_metabox_handling'][ PHP_INT_MAX ], 'ACF is told the copy is done.' );

// One INSERT stores what ACF would: sanitized, serialized, in order; core's own keys are left out.
mrn_rev_reset();
mrn_rev_copy();
$inserts = mrn_rev_inserts();
mrn_rev_expect( 1 === count( $inserts ), 'The copy is one INSERT.' );
mrn_rev_expect( "INSERT INTO wp_postmeta (post_id, meta_key, meta_value) VALUES (900, 'title', 'IT\\'S'),(900, '_title', 'field_a'),(900, 'rows', '" . addslashes( serialize( array( 'x', 'y' ) ) ) . "'),(900, '_rows', 'field_b')" === $inserts[0], 'Rows are sanitized, serialized and keep ACF order: ' . $inserts[0] );
mrn_rev_expect( false === strpos( $inserts[0], 'footnotes' ), 'Keys core copies itself are left to core.' );
mrn_rev_expect( array( 'post_meta:900' ) === $GLOBALS['t']['cleared'] && 1 === $GLOBALS['t']['changed'], 'The revision cache and last-changed time are updated once.' );
mrn_rev_expect( true === mrn_base_stack_bulk_revision_meta_skip_acf( false ), 'ACF skips its copy for this revision.' );
mrn_base_stack_bulk_revision_meta_copy_done();
mrn_rev_expect( false === mrn_base_stack_bulk_revision_meta_skip_acf( false ), 'ACF is not skipped after the revision hook.' );

// Keys the revision already holds go through ACF's per-key path.
mrn_rev_reset();
$GLOBALS['wpdb']->keys = array( '_title' );
mrn_rev_copy();
mrn_rev_expect( false === strpos( mrn_rev_inserts()[0], "'_title'" ), 'An existing key is not inserted again.' );
mrn_rev_expect( array( '_title' => 'field_a', 'footnotes' => 'f' ) === $GLOBALS['t']['single'][900], 'Existing and core keys use update_meta().' );

// Short-circuit filters still decide per key.
mrn_rev_reset();
$GLOBALS['t']['short'] = array( 'update_post_metadata' => array( 'title' => false ), 'add_post_metadata' => array( 'rows' => 0 ) );
mrn_rev_copy();
mrn_rev_expect( false === strpos( mrn_rev_inserts()[0], "'title'" ) && false === strpos( mrn_rev_inserts()[0], "'rows'" ) && false !== strpos( mrn_rev_inserts()[0], "'_rows'" ), 'A short-circuited key is not written.' );

// Cases left to ACF: no copy, ACF not skipped.
foreach (
	array(
		'switch off'         => array( 'enabled', false ),
		'filter off'         => array( 'bulk', false ),
		'before ACF saved'   => array( 'acf_saved', 0 ),
		'not latest'         => array( 'latest', 777 ),
		'ACF already skipped' => array( 'skip', true ),
	) as $label => $change
) {
	mrn_rev_reset();
	$GLOBALS['t'][ $change[0] ] = $change[1];
	mrn_rev_copy();
	mrn_rev_expect( array() === $GLOBALS['wpdb']->log && 0 === mrn_base_stack_bulk_revision_meta_copied(), "No bulk copy when {$label}." );
}
mrn_rev_reset();
$_POST['_acf_changed']        = '1';
$GLOBALS['t']['autosave'] = true;
mrn_rev_copy();
unset( $_POST['_acf_changed'] );
mrn_rev_expect( array() === $GLOBALS['wpdb']->log, 'No bulk copy for a Classic Editor autosave with its own values.' );
mrn_rev_reset();
$GLOBALS['t']['action'] = '_wp_put_post_revision';
mrn_base_stack_bulk_revision_meta_copy( 900, 41 );
mrn_rev_expect( array() === $GLOBALS['wpdb']->log, 'No bulk copy when the revision belongs to another page.' );

// A failed INSERT leaves the copy to ACF.
mrn_rev_reset();
$GLOBALS['wpdb']->fail = true;
mrn_rev_copy();
mrn_rev_expect( 0 === mrn_base_stack_bulk_revision_meta_copied() && false === mrn_base_stack_bulk_revision_meta_skip_acf( false ), 'ACF copies when the INSERT fails.' );
mrn_rev_expect( array( 'post_meta:900' ) === $GLOBALS['t']['cleared'], 'The cache is cleared before ACF copies.' );

// Large copies are split into several INSERTs.
mrn_rev_reset();
$GLOBALS['t']['meta'] = array();
for ( $i = 0; $i < 300; $i++ ) {
	$GLOBALS['t']['meta'][ "k{$i}" ]  = str_repeat( 'v', 4000 );
	$GLOBALS['t']['meta'][ "_k{$i}" ] = 'field_' . $i;
}
mrn_rev_copy();
$inserts = mrn_rev_inserts();
mrn_rev_expect( count( $inserts ) >= 2 && 600 === array_sum( array_map( function ( $sql ) { return substr_count( $sql, '(900, ' ); }, $inserts ) ), 'Every row is written across chunks.' );

// Delete: one statement for a revision, nothing for other posts or with the switch off.
mrn_rev_reset();
mrn_base_stack_bulk_revision_meta_delete( 901, (object) array( 'post_type' => 'revision' ) );
mrn_rev_expect( array( 'DELETE wp_postmeta post_id=901' ) === $GLOBALS['wpdb']->log && array( 'post_meta:901' ) === $GLOBALS['t']['cleared'] && 1 === $GLOBALS['t']['changed'], 'A revision\'s values go in one DELETE.' );
foreach ( array( 'page' => array( (object) array( 'post_type' => 'page' ), true ), 'no post' => array( null, true ), 'switch off' => array( (object) array( 'post_type' => 'revision' ), false ) ) as $label => $case ) {
	mrn_rev_reset();
	$GLOBALS['t']['enabled'] = $case[1];
	mrn_base_stack_bulk_revision_meta_delete( 901, $case[0] );
	mrn_rev_expect( array() === $GLOBALS['wpdb']->log, "No bulk delete for {$label}." );
}

echo "revision meta bulk: ok\n";
