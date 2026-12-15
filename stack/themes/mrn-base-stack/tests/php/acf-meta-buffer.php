<?php
// phpcs:ignoreFile -- Standalone harness; real saves are covered on the local fixture.
/**
 * Guard the held ACF writes: for random sequences of adds, updates, deletes
 * and reads, holding must give exactly the reads and the stored values that
 * writing each call straight away gives.
 *
 * The harness carries a small copy of core's metadata API (add_metadata,
 * update_metadata, delete_metadata, get_metadata_raw, metadata_exists,
 * update_meta_cache) over an in-memory table, with core's filter order.
 *
 * Run: php stack/themes/mrn-base-stack/tests/php/acf-meta-buffer.php
 *
 * @package mrn-base-stack
 */

// ---- Hooks ----------------------------------------------------------------
$GLOBALS['hooks'] = array();
function add_filter( $hook, $callback, $priority = 10, $args = 1 ) {
	$GLOBALS['hooks'][ $hook ][ $priority ][] = array( $callback, $args );
}
function add_action( $hook, $callback, $priority = 10, $args = 1 ) { add_filter( $hook, $callback, $priority, $args ); }
function apply_filters( $hook, $value, ...$args ) {
	if ( empty( $GLOBALS['hooks'][ $hook ] ) ) {
		return $value;
	}
	$byp = $GLOBALS['hooks'][ $hook ];
	ksort( $byp );
	foreach ( $byp as $cbs ) {
		foreach ( $cbs as $cb ) {
			$value = call_user_func_array( $cb[0], array_slice( array_merge( array( $value ), $args ), 0, $cb[1] ) );
		}
	}
	return $value;
}
function do_action( $hook, ...$args ) {
	$GLOBALS['actions'][] = $hook;
	if ( 'acf/save_post' === $hook ) {
		apply_filters( $hook, ...$args );
	}
}

// ---- Environment ----------------------------------------------------------
$GLOBALS['t'] = array( 'enabled' => true, 'bulk' => true, 'label' => 'acf:42', 'keep' => 42 );
function mrn_base_stack_save_transaction_enabled() { return $GLOBALS['t']['enabled']; }
function mrn_base_stack_save_transaction_state() { return array( 'label' => $GLOBALS['t']['label'], 'keep' => $GLOBALS['t']['keep'] ); }
add_filter( 'mrn_base_stack_bulk_acf_meta_enabled', function ( $on ) { return $on && $GLOBALS['t']['bulk']; } );
function wp_slash( $v ) { return is_array( $v ) ? array_map( 'wp_slash', $v ) : ( is_string( $v ) ? addslashes( $v ) : $v ); }
function wp_unslash( $v ) { return is_array( $v ) ? array_map( 'wp_unslash', $v ) : ( is_string( $v ) ? stripslashes( $v ) : $v ); }
function sanitize_meta( $key, $value, $type, $subtype = '' ) { return 'up' === $key && is_string( $value ) ? strtoupper( $value ) : $value; }
function get_object_subtype( $type, $id ) { return 'page'; }
// Reversible stand-in for PHP serialization: arrays (and strings that look encoded) are wrapped, as core does.
function maybe_serialize( $v ) { return ( is_array( $v ) || is_object( $v ) || is_serialized( $v ) ) ? 'S:' . json_encode( $v ) : $v; }
function is_serialized( $v ) { return is_string( $v ) && 0 === strpos( $v, 'S:' ); }
function maybe_unserialize( $v ) { return is_serialized( $v ) ? json_decode( substr( $v, 2 ), true ) : $v; }
$GLOBALS['changed'] = 0;
function wp_cache_set_posts_last_changed() { $GLOBALS['changed']++; }

// ---- Runtime cache --------------------------------------------------------
$GLOBALS['cache'] = array();
function wp_cache_get( $id, $group ) { return $GLOBALS['cache'][ $group ][ $id ] ?? false; }
function wp_cache_set( $id, $data, $group ) { $GLOBALS['cache'][ $group ][ $id ] = $data; return true; }
function wp_cache_add( $id, $data, $group ) { if ( isset( $GLOBALS['cache'][ $group ][ $id ] ) ) { return false; } return wp_cache_set( $id, $data, $group ); }
function wp_cache_delete( $id, $group ) { unset( $GLOBALS['cache'][ $group ][ $id ] ); return true; }

// ---- Table and wpdb -------------------------------------------------------
class MRN_Test_DB {
	public $postmeta = 'wp_postmeta';
	public $rows     = array();
	public $next     = 1;
	public $prepared = array();
	public $log      = array();
	public $fail_on  = '';
	public $savepoint = null;
	public function prepare( $sql, ...$args ) {
		if ( 1 === count( $args ) && is_array( $args[0] ) ) {
			$args = $args[0];
		}
		$token                    = '@@' . count( $this->prepared ) . '@@';
		$this->prepared[ $token ] = array( $sql, $args );
		return $token;
	}
	public function query( $sql ) {
		$this->log[] = $sql;
		if ( '' !== $this->fail_on && 0 === strpos( $sql, $this->fail_on ) ) {
			return false;
		}
		if ( 'SAVEPOINT mrn_bulk_acf_meta' === $sql ) {
			$this->savepoint = array( $this->rows, $this->next );
			return 0;
		}
		if ( 'ROLLBACK TO SAVEPOINT mrn_bulk_acf_meta' === $sql ) {
			list( $this->rows, $this->next ) = $this->savepoint;
			return 0;
		}
		if ( 'RELEASE SAVEPOINT mrn_bulk_acf_meta' === $sql ) {
			$this->savepoint = null;
			return 0;
		}
		if ( isset( $this->prepared[ $sql ] ) ) {
			list( $tpl, $args ) = $this->prepared[ $sql ];
			if ( 0 === strpos( $tpl, 'DELETE FROM wp_postmeta WHERE post_id = %d AND meta_key IN' ) ) {
				$post = array_shift( $args );
				$n    = 0;
				foreach ( $this->rows as $id => $row ) {
					if ( $row[0] === $post && in_array( $row[1], $args, true ) ) {
						unset( $this->rows[ $id ] );
						$n++;
					}
				}
				return $n;
			}
		}
		if ( 0 === strpos( $sql, 'INSERT INTO wp_postmeta (post_id, meta_key, meta_value) VALUES ' ) ) {
			preg_match_all( '/@@\d+@@/', $sql, $m );
			foreach ( $m[0] as $token ) {
				list( , $args ) = $this->prepared[ $token ];
				$this->insert( $args[0], $args[1], $args[2] );
			}
			return count( $m[0] );
		}
		throw new RuntimeException( 'Unexpected query: ' . $sql );
	}
	public function insert( $post, $key, $value ) {
		$this->rows[ $this->next ] = array( $post, $key, null === $value ? null : (string) $value );
		return $this->next++;
	}
	public function ids( $post, $key, $value = null ) {
		$ids = array();
		foreach ( $this->rows as $id => $row ) {
			if ( $row[0] === $post && $row[1] === $key && ( null === $value || $row[2] === $value ) ) {
				$ids[] = $id;
			}
		}
		return $ids;
	}
	public function by_key( $post ) {
		$out = array();
		foreach ( $this->rows as $row ) {
			if ( $row[0] === $post ) {
				$out[ $row[1] ][] = $row[2];
			}
		}
		ksort( $out );
		return $out;
	}
}
$GLOBALS['wpdb'] = new MRN_Test_DB();

// ---- Core metadata API (post only), as wp-includes/meta.php ----------------
function update_meta_cache( $type, $ids ) {
	global $wpdb;
	$out = array();
	foreach ( $ids as $id ) {
		$c = $wpdb->by_key_ordered( $id );
		wp_cache_add( $id, $c, 'post_meta' );
		$out[ $id ] = $c;
	}
	return $out;
}
function add_metadata( $type, $id, $key, $value, $unique = false ) {
	global $wpdb;
	$key   = wp_unslash( $key );
	$value = sanitize_meta( $key, wp_unslash( $value ), $type );
	$check = apply_filters( 'add_post_metadata', null, $id, $key, $value, $unique );
	if ( null !== $check ) {
		return $check;
	}
	if ( $unique && $wpdb->ids( $id, $key ) ) {
		return false;
	}
	$raw = $value;
	do_action( 'add_post_meta', $id, $key, $raw );
	$mid = $wpdb->insert( $id, $key, maybe_serialize( $value ) );
	wp_cache_delete( $id, 'post_meta' );
	do_action( 'added_post_meta', $mid, $id, $key, $raw );
	return $mid;
}
function update_metadata( $type, $id, $key, $value, $prev = '' ) {
	global $wpdb;
	$raw_key = $key;
	$passed  = $value;
	$key     = wp_unslash( $key );
	$value   = sanitize_meta( $key, wp_unslash( $value ), $type );
	$check   = apply_filters( 'update_post_metadata', null, $id, $key, $value, $prev );
	if ( null !== $check ) {
		return (bool) $check;
	}
	if ( empty( $prev ) ) {
		$old = get_metadata_raw( $type, $id, $key );
		if ( is_countable( $old ) && 1 === count( $old ) && $old[0] === $value ) {
			return false;
		}
	}
	$ids = $wpdb->ids( $id, $key );
	if ( ! $ids ) {
		return add_metadata( $type, $id, $raw_key, $passed );
	}
	$stored = maybe_serialize( $value );
	$match  = empty( $prev ) ? null : (string) maybe_serialize( $prev );
	do_action( 'update_post_meta', $ids, $id, $key, $value );
	foreach ( $wpdb->ids( $id, $key, $match ) as $mid ) {
		$wpdb->rows[ $mid ][2] = null === $stored ? null : (string) $stored;
	}
	wp_cache_delete( $id, 'post_meta' );
	do_action( 'updated_post_meta', $ids, $id, $key, $value );
	return true;
}
function delete_metadata( $type, $id, $key, $value = '', $delete_all = false ) {
	global $wpdb;
	$key   = wp_unslash( $key );
	$value = wp_unslash( $value );
	$check = apply_filters( 'delete_post_metadata', null, $id, $key, $value, $delete_all );
	if ( null !== $check ) {
		return (bool) $check;
	}
	$match = ( '' !== $value && null !== $value && false !== $value ) ? (string) maybe_serialize( $value ) : null;
	$ids   = $wpdb->ids( $id, $key, $match );
	if ( ! $ids ) {
		return false;
	}
	do_action( 'delete_post_meta', $ids, $id, $key, $value );
	foreach ( $ids as $mid ) {
		unset( $wpdb->rows[ $mid ] );
	}
	wp_cache_delete( $id, 'post_meta' );
	do_action( 'deleted_post_meta', $ids, $id, $key, $value );
	return true;
}
function get_metadata_raw( $type, $id, $key = '', $single = false ) {
	$check = apply_filters( 'get_post_metadata', null, $id, $key, $single, $type );
	if ( null !== $check ) {
		return ( $single && is_array( $check ) ) ? $check[0] : $check;
	}
	$cache = wp_cache_get( $id, 'post_meta' );
	if ( ! $cache ) {
		$cache = update_meta_cache( $type, array( $id ) );
		$cache = $cache[ $id ] ?? array();
	}
	if ( ! $key ) {
		return $cache;
	}
	if ( isset( $cache[ $key ] ) ) {
		return $single ? maybe_unserialize( $cache[ $key ][0] ) : array_map( 'maybe_unserialize', $cache[ $key ] );
	}
	return null;
}
function get_metadata( $type, $id, $key = '', $single = false ) {
	$v = get_metadata_raw( $type, $id, $key, $single );
	return null !== $v ? $v : ( $single ? '' : array() );
}
function metadata_exists( $type, $id, $key ) {
	$check = apply_filters( 'get_post_metadata', null, $id, $key, true, $type );
	if ( null !== $check ) {
		return (bool) $check;
	}
	$cache = wp_cache_get( $id, 'post_meta' );
	if ( ! $cache ) {
		$cache = update_meta_cache( $type, array( $id ) );
		$cache = $cache[ $id ] ?? array();
	}
	return isset( $cache[ $key ] );
}
// update_meta_cache needs rows grouped in meta_id order, as SQL returns them.
class MRN_Test_DB_Ordered extends MRN_Test_DB {
	public function by_key_ordered( $post ) {
		$out = array();
		ksort( $this->rows );
		foreach ( $this->rows as $row ) {
			if ( $row[0] === $post ) {
				$out[ $row[1] ][] = $row[2];
			}
		}
		return $out;
	}
}

// A plugin filter that refuses some writes, as SEOPress does for its keys.
add_filter( 'add_post_metadata', function ( $check, $id, $key ) { return 'refused' === $key ? false : $check; }, 10, 3 );
add_filter( 'update_post_metadata', function ( $check, $id, $key ) { return 'refused' === $key ? false : $check; }, 10, 3 );
// One that only refuses new rows, so an update of a missing key is refused on its add.
add_filter( 'add_post_metadata', function ( $check, $id, $key ) { return 'addonly' === $key ? 0 : $check; }, 10, 3 );

require dirname( __DIR__, 2 ) . '/inc/editor-acf-meta-buffer.php';

// ---- Helpers --------------------------------------------------------------
$failures = 0;
function check( $ok, $label ) {
	global $failures;
	if ( ! $ok ) {
		$failures++;
		fwrite( STDERR, "FAIL: {$label}\n" );
	}
}
function seed_table() {
	$GLOBALS['wpdb']  = new MRN_Test_DB_Ordered();
	$GLOBALS['cache']   = array();
	$GLOBALS['actions'] = array();
	$db                 = $GLOBALS['wpdb'];
	foreach ( array( 'a' => 'one', 'b' => maybe_serialize( array( 'x', 1 ) ), 'c' => '7', 'multi' => 'm1', 'up' => 'LOW', 'refused' => 'r' ) as $k => $v ) {
		$db->insert( 42, $k, $v );
	}
	$db->insert( 42, 'multi', 'm2' );
	$db->insert( 99, 'a', 'other post' );
}
function random_ops( $seed, $n ) {
	mt_srand( $seed );
	$keys   = array( 'a', 'b', 'c', 'd', 'e', 'multi', 'up', 'refused', 'addonly', 'f_0_x', 'f_1_x' );
	$values = array( 'one', 'two', "it's", '7', 7, array( 'x', 1 ), array(), '', 'a\\b', 'low' );
	$ops    = array();
	for ( $i = 0; $i < $n; $i++ ) {
		$ops[] = array( mt_rand( 0, 9 ), $keys[ mt_rand( 0, count( $keys ) - 1 ) ], $values[ mt_rand( 0, count( $values ) - 1 ) ], mt_rand( 0, 3 ) );
	}
	return $ops;
}
function run_ops( $ops, $bulk, $fail_on = '' ) {
	seed_table();
	$GLOBALS['t']['bulk']       = $bulk;
	$GLOBALS['wpdb']->fail_on   = $fail_on;
	$GLOBALS['actions']         = array();
	$reads                      = array();
	mrn_base_stack_bulk_acf_meta_begin( 42 );
	foreach ( $ops as $op ) {
		list( $kind, $key, $value, $extra ) = $op;
		switch ( $kind ) {
			case 0:
			case 1:
				update_metadata( 'post', 42, $key, wp_slash( $value ) );
				break;
			case 2:
				add_metadata( 'post', 42, $key, wp_slash( $value ), 3 === $extra );
				break;
			case 3:
			case 4:
				delete_metadata( 'post', 42, $key, 3 === $extra ? 'm1' : '' );
				break;
			case 5:
				$reads[] = get_metadata( 'post', 42, $key, true );
				break;
			case 6:
				$reads[] = get_metadata( 'post', 42, $key, false );
				break;
			case 7:
				$reads[] = metadata_exists( 'post', 42, $key );
				break;
			case 8:
				if ( 0 === $extra ) {
					$all = get_metadata( 'post', 42 );
					ksort( $all );
					$reads[] = $all;
				} elseif ( 1 === $extra ) {
					// Another callback clears the page's cache mid-save.
					wp_cache_delete( 42, 'post_meta' );
				} else {
					update_metadata( 'post', 42, $key, wp_slash( $value ), 'one' );
				}
				break;
			case 9:
				update_metadata( 'post', 99, $key, wp_slash( $value ) );
				$reads[] = get_metadata( 'post', 99, $key, false );
				break;
		}
	}
	mrn_base_stack_bulk_acf_meta_end();
	return array(
		'reads'   => $reads,
		'page'    => $GLOBALS['wpdb']->by_key( 42 ),
		'other'   => $GLOBALS['wpdb']->by_key( 99 ),
		'log'     => $GLOBALS['wpdb']->log,
		'actions' => $GLOBALS['actions'],
	);
}

// ---- Hooks are where the save transaction expects them ---------------------
check( isset( $GLOBALS['hooks']['acf/save_post'][9] ), 'begins before ACF save (10)' );
check( isset( $GLOBALS['hooks']['acf/save_post'][11] ) && isset( $GLOBALS['hooks']['acf/save_post'][ PHP_INT_MAX - 1 ] ), 'writes right after ACF save and before the commit' );
foreach ( array( 'add_post_metadata', 'update_post_metadata', 'delete_post_metadata', 'get_post_metadata' ) as $hook ) {
	check( isset( $GLOBALS['hooks'][ $hook ][ PHP_INT_MAX ] ), "{$hook} runs after other filters" );
}

// ---- Random sequences: held writes match immediate writes ------------------
$sequences = 0;
for ( $seed = 1; $seed <= 3000; $seed++ ) {
	$ops   = random_ops( $seed, 1 + $seed % 40 );
	$plain = run_ops( $ops, false );
	$held  = run_ops( $ops, true );
	check( $plain['reads'] === $held['reads'], "seed {$seed}: reads match" );
	check( $plain['page'] === $held['page'], "seed {$seed}: stored page values match" );
	check( $plain['other'] === $held['other'], "seed {$seed}: other post untouched by holding" );
	$failed = run_ops( $ops, true, 'INSERT INTO' );
	check( $plain['reads'] === $failed['reads'], "seed {$seed}: reads match when the bulk insert fails" );
	check( $plain['page'] === $failed['page'], "seed {$seed}: failed bulk insert falls back to the same values" );
	$failed = run_ops( $ops, true, '@@' );
	check( $plain['page'] === $failed['page'], "seed {$seed}: failed bulk delete falls back to the same values" );
	$sequences++;
	if ( $failures > 5 ) {
		break;
	}
}

// ---- The shifting-row pattern turns into a few statements -----------------
seed_table();
for ( $i = 0; $i < 300; $i++ ) {
	$GLOBALS['wpdb']->insert( 42, "rows_{$i}_text", "v{$i}" );
	$GLOBALS['wpdb']->insert( 42, "_rows_{$i}_text", 'field_t' );
}
$ops = array();
for ( $i = 0; $i < 299; $i++ ) {
	// Row i now holds what row i+1 held, under a layout with other names.
	$ops[] = array( 3, "rows_{$i}_text", '', 0 );
	$ops[] = array( 3, "_rows_{$i}_text", '', 0 );
	$ops[] = array( 0, "rows_{$i}_img", 'v' . ( $i + 1 ), 0 );
	$ops[] = array( 0, "_rows_{$i}_img", 'field_i', 0 );
}
$ops[] = array( 3, 'rows_299_text', '', 0 );
$ops[] = array( 3, '_rows_299_text', '', 0 );
$shift = function ( $bulk ) use ( $ops ) {
	$GLOBALS['t']['bulk'] = $bulk;
	$GLOBALS['wpdb']->log = array();
	$before               = $GLOBALS['wpdb']->rows;
	$GLOBALS['cache']     = array();
	mrn_base_stack_bulk_acf_meta_begin( 42 );
	foreach ( $ops as $op ) {
		0 === $op[0] ? update_metadata( 'post', 42, $op[1], $op[2] ) : delete_metadata( 'post', 42, $op[1] );
	}
	mrn_base_stack_bulk_acf_meta_end();
	$out                     = array( $GLOBALS['wpdb']->by_key( 42 ), count( $GLOBALS['wpdb']->log ) );
	$GLOBALS['wpdb']->rows   = $before;
	return $out;
};
list( $plain_rows ) = $shift( false );
$GLOBALS['changed'] = 0;
list( $held_rows, $queries ) = $shift( true );
check( $plain_rows === $held_rows, 'shifted rows store the same values' );
check( $queries <= 5, "shifted rows take a few statements ({$queries})" );
check( 1 === $GLOBALS['changed'], 'posts last-changed updated once' );
check( false === wp_cache_get( 42, 'post_meta' ), 'page cache cleared after writing' );

// ---- Off switches leave every call to core --------------------------------
foreach ( array( 'enabled' => false, 'bulk' => false, 'label' => 'revision:5', 'keep' => 0 ) as $field => $value ) {
	$saved                  = $GLOBALS['t'];
	$GLOBALS['t'][ $field ] = $value;
	seed_table();
	mrn_base_stack_bulk_acf_meta_begin( 42 );
	delete_metadata( 'post', 42, 'a' );
	check( ! $GLOBALS['wpdb']->ids( 42, 'a' ), "{$field} off: delete runs straight away" );
	check( in_array( 'deleted_post_meta', $GLOBALS['actions'], true ), "{$field} off: core actions fire" );
	mrn_base_stack_bulk_acf_meta_end();
	$GLOBALS['t'] = $saved;
}
// Outside ACF's save (after priority 11) nothing is held.
seed_table();
mrn_base_stack_bulk_acf_meta_begin( 42 );
mrn_base_stack_bulk_acf_meta_end();
delete_metadata( 'post', 42, 'a' );
check( ! $GLOBALS['wpdb']->ids( 42, 'a' ), 'after the save window: delete runs straight away' );

if ( $failures ) {
	fwrite( STDERR, "acf meta buffer: {$failures} failure(s)\n" );
	exit( 1 );
}
echo "acf meta buffer: ok ({$sequences} random sequences)\n";
