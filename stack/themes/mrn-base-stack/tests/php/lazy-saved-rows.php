<?php
// phpcs:ignoreFile -- Standalone hook harness; real rendering/save is covered by the local fixture.
/**
 * Guard deferred saved-row boundaries and the save-time refill of moved rows.
 *
 * Run: php stack/themes/mrn-base-stack/tests/php/lazy-saved-rows.php
 *
 * @package mrn-base-stack
 */

function add_action( ...$args ) {}
function add_filter( ...$args ) {}
function apply_filters( $hook, $value ) { return $value; }
function wp_doing_ajax() { return false; }
function wp_script_is( ...$args ) { return true; }
function wp_strip_all_tags( $text ) { return trim( strip_tags( $text ) ); }
function wp_unslash( $value ) { return $value; }
function wp_slash( $value ) { return $value; }
function sanitize_text_field( $value ) { return $value; }
function absint( $value ) { return abs( (int) $value ); }
function wp_verify_nonce( $nonce, $action ) { return 'good' === $nonce && 'mrn_base_stack_lazy_saved_rows_42' === $action; }
function current_user_can( ...$args ) { return true; }
function acf_allow_unfiltered_html() { return empty( $GLOBALS['mrn_test_restricted'] ); }
function map_deep( $value, $callback ) { return is_array( $value ) ? array_map( static function ( $item ) use ( $callback ) { return map_deep( $item, $callback ); }, $value ) : $callback( $value ); }
function wp_kses_normalize_entities( $value ) { return preg_replace( '/&(?!\w+;)/', '&amp;', $value ); }
// Decodes a bare &region= and drops scripts, as WordPress 7.2 does.
function wp_kses_post( $value ) { return str_replace( '&region', '&reg;ion', preg_replace( '#<script.*?</script>#s', '', (string) $value ) ); }
function acf_is_empty( $value ) { return '' === $value || null === $value; }
function wp_json_encode( $value ) { return json_encode( $value ); }
function __( $text ) { return $text; }
function esc_html( $text ) { return $text; }
function esc_html__( $text ) { return $text; }
class MRN_Test_Stop extends Exception {}
function wp_send_json_error( $data ) { throw new MRN_Test_Stop( 'json:' . $data['code'] ); }
function wp_die( ...$args ) { throw new MRN_Test_Stop( "die" ); }

require dirname( __DIR__, 2 ) . '/inc/builder/lazy-layouts.php';
require dirname( __DIR__, 2 ) . '/inc/builder/lazy-saved-rows.php';

function mrn_lazy_rows_expect( $condition, $message ) {
	if ( ! $condition ) {
		throw new RuntimeException( $message );
	}
}

// Render boundaries.
$state = &mrn_base_stack_lazy_saved_rows_state();
$child = array( 'type' => 'text', 'key' => 'field_heading', '_name' => 'heading', 'prefix' => 'acf[field_mrn_page_content_rows][row-1]', 'value' => '<b>Our</b>  process' );
mrn_lazy_rows_expect( $child === mrn_base_stack_prepare_lazy_saved_row( $child ), 'Nothing is deferred unless the editor screen enabled it.' );

$state['active'] = true;
$root            = array( 'type' => 'flexible_content', 'key' => 'field_mrn_page_content_rows', 'prefix' => 'acf' );
mrn_lazy_rows_expect( $root === mrn_base_stack_prepare_lazy_saved_row( $root ), 'The builder field itself renders.' );
$client = array( 'type' => 'flexible_content', 'key' => 'field_client_rows', 'prefix' => 'acf' );
mrn_base_stack_prepare_lazy_saved_row( $client );

$first           = $child;
$first['prefix'] = 'acf[field_mrn_page_content_rows][row-0]';
mrn_lazy_rows_expect( $first === mrn_base_stack_prepare_lazy_saved_row( $first ), 'The first saved row renders immediately.' );
mrn_lazy_rows_expect( false === mrn_base_stack_prepare_lazy_saved_row( $child ), 'Later saved rows defer their fields.' );
mrn_lazy_rows_expect( 'Our process' === $state['fields']['field_mrn_page_content_rows'][1]['heading'], 'A deferred row keeps the outline title its fields would give.' );

$group = array(
	'type'       => 'group',
	'key'        => 'field_intro',
	'_name'      => 'intro',
	'prefix'     => 'acf[field_mrn_page_content_rows][row-2]',
	'sub_fields' => array( array( 'type' => 'text', 'key' => 'field_internal', '_name' => 'internal_name' ) ),
	'value'      => array( 'field_internal' => 'Pricing table' ),
);
mrn_lazy_rows_expect( false === mrn_base_stack_prepare_lazy_saved_row( $group ), 'Groups in a deferred row defer.' );
mrn_lazy_rows_expect( 'Pricing table' === $state['fields']['field_mrn_page_content_rows'][2]['internal_name'], 'Titles inside groups are found.' );

foreach ( array(
	'acf[field_mrn_page_content_rows][acfcloneindex]'                    => 'Add-layout templates keep their own deferral.',
	'acf[field_mrn_page_content_rows][row-3][field_mrn_card_rows][row-0]' => 'Nested rows are not top-level rows.',
	'acf[field_client_rows][row-4]'                                       => 'Other flexible-content owners keep native rendering.',
	'acf[field_mrn_page_content_rows][6f1a2b3c]'                          => 'Rows added in the editor are never deferred.',
) as $prefix => $message ) {
	$other           = $child;
	$other['prefix'] = $prefix;
	mrn_lazy_rows_expect( $other === mrn_base_stack_prepare_lazy_saved_row( $other ), $message );
}

mrn_lazy_rows_expect( mrn_base_stack_is_unopened_saved_row( array( 'acf_fc_layout' => 'card', 'acf_fc_layout_disabled' => '0', 'acf_fc_layout_custom_label' => '' ) ), 'A row with only ACF row inputs was never opened.' );
mrn_lazy_rows_expect( ! mrn_base_stack_is_unopened_saved_row( array( 'acf_fc_layout' => 'card', 'field_heading' => '' ) ), 'A row with field inputs was opened.' );

// Save-time refill.
$GLOBALS['mrn_test_stored'] = array( 'basic', 'card', 'card', 'basic' );
$GLOBALS['mrn_test_meta']   = array(
	'page_content_rows_1_heading' => 'One',
	'page_content_rows_2_heading' => 'Two',
	'page_content_rows_3_heading' => 'Three',
);
function acf_get_field( $key ) {
	return 'field_mrn_page_content_rows' === $key ? array( 'type' => 'flexible_content', 'key' => $key, 'name' => 'page_content_rows' ) : false;
}
function acf_get_metadata_by_field( $post_id, $field ) { return $GLOBALS['mrn_test_stored']; }
function acf_get_value( $post_id, $field ) { return $GLOBALS['mrn_test_meta'][ $field['name'] ] ?? null; }
function acf_get_field_type( $type ) {
	return new class() {
		public function get_layout( $name, $field ) {
			return array( 'name' => $name, 'sub_fields' => array( array( 'key' => 'field_heading', 'name' => 'heading' ), array( 'key' => 'field_tab', 'name' => '' ) ) );
		}
	};
}

function mrn_lazy_rows_post( array $rows, $preview = false ) {
	$_POST = array(
		'mrn_lazy_saved_rows'       => '1',
		'mrn_lazy_saved_rows_nonce' => 'good',
		'post_ID'                   => '42',
		'acf'                       => array( 'field_mrn_page_content_rows' => $rows, 'field_other' => array( 'x' ) ),
	);
	if ( $preview ) {
		$_POST['wp-preview'] = 'dopreview';
	}
}
$stub = function ( $layout ) {
	return array( 'acf_fc_layout' => $layout, 'acf_fc_layout_disabled' => '0', 'acf_fc_layout_custom_label' => '' );
};

// In place: nothing to refill; ACF keeps what it does not receive.
mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-1' => $stub( 'card' ), 'row-2' => $stub( 'card' ), 'row-3' => $stub( 'basic' ) ) );
$before = $_POST;
mrn_base_stack_refill_lazy_saved_rows( 42 );
mrn_lazy_rows_expect( $before === $_POST, 'Unopened rows in place are submitted unchanged.' );

// Moved: row-3 now at position 1, rows 1 and 2 shifted down.
mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-3' => $stub( 'basic' ), 'row-1' => $stub( 'card' ), 'row-2' => $stub( 'card' ) ) );
mrn_base_stack_refill_lazy_saved_rows( 42 );
$rows = $_POST['acf']['field_mrn_page_content_rows'];
mrn_lazy_rows_expect( 'Three' === $rows['row-3']['field_heading'] && 'One' === $rows['row-1']['field_heading'] && 'Two' === $rows['row-2']['field_heading'], 'Moved rows carry their own stored values.' );
mrn_lazy_rows_expect( ! array_key_exists( 'field_tab', $rows['row-3'] ) && '0' === $rows['row-3']['acf_fc_layout_disabled'], 'Unnamed fields are skipped and row inputs kept.' );
mrn_lazy_rows_expect( 'Zero' === $rows['row-0']['field_heading'], 'Opened rows are left as submitted.' );

// Refilled values get the restricted user's HTML rules without damage to links, classes or URL parameters.
$GLOBALS['mrn_test_restricted']                         = true;
$GLOBALS['mrn_test_meta']['page_content_rows_3_heading'] = '<a class="two words" href="https://example.com/?a=1&region=2">x</a><script>alert(1)</script>';
mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-3' => $stub( 'basic' ) ) );
mrn_base_stack_refill_lazy_saved_rows( 42 );
mrn_lazy_rows_expect( '<a class="two words" href="https://example.com/?a=1&amp;region=2">x</a>' === $_POST['acf']['field_mrn_page_content_rows']['row-3']['field_heading'], 'Moved rows keep allowed HTML and URL parameters, and drop scripts.' );
$GLOBALS['mrn_test_restricted']                         = false;
$GLOBALS['mrn_test_meta']['page_content_rows_3_heading'] = 'Three';

// Deleted row before stubs: later rows shift and are refilled.
mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-2' => $stub( 'card' ), 'row-3' => $stub( 'basic' ) ) );
mrn_base_stack_refill_lazy_saved_rows( 42 );
mrn_lazy_rows_expect( 'Two' === $_POST['acf']['field_mrn_page_content_rows']['row-2']['field_heading'], 'Rows after a deletion carry their own values.' );

// Preview: every unopened row is submitted, even in place.
mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-1' => $stub( 'card' ) ), true );
mrn_base_stack_refill_lazy_saved_rows( 99 );
mrn_lazy_rows_expect( 'One' === $_POST['acf']['field_mrn_page_content_rows']['row-1']['field_heading'], 'Previews receive unopened rows.' );

// Stored page changed under the form: leave the builder as stored.
mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-2' => $stub( 'card' ), 'row-1' => $stub( 'basic' ) ) );
mrn_base_stack_refill_lazy_saved_rows( 42 );
mrn_lazy_rows_expect( ! isset( $_POST['acf']['field_mrn_page_content_rows'] ) && isset( $_POST['acf']['field_other'] ), 'A stale form never writes one row over another.' );

// Bad nonce or unmarked form: untouched.
mrn_lazy_rows_post( array( 'row-3' => $stub( 'basic' ) ) );
$_POST['mrn_lazy_saved_rows_nonce'] = 'bad';
$before = $_POST;
mrn_base_stack_refill_lazy_saved_rows( 42 );
mrn_lazy_rows_expect( $before === $_POST, 'An unverified form is not refilled.' );

// After a save in place, a row's id keeps the position it was rendered at; the posted map says where it is stored now.
mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-2' => $stub( 'card' ), 'row-1' => $stub( 'card' ), 'row-3' => $stub( 'basic' ) ) );
$_POST['mrn_lazy_saved_rows_index'] = array( 'field_mrn_page_content_rows' => array( 'row-2' => '1', 'row-1' => '2' ) );
$before = $_POST;
mrn_base_stack_refill_lazy_saved_rows( 42 );
mrn_lazy_rows_expect( $before === $_POST, 'Rows at the stored position the map gives them are submitted unchanged.' );

mrn_lazy_rows_post( array( 'row-0' => array( 'acf_fc_layout' => 'basic', 'field_heading' => 'Zero' ), 'row-1' => $stub( 'card' ), 'row-2' => $stub( 'card' ), 'row-3' => $stub( 'basic' ) ) );
$_POST['mrn_lazy_saved_rows_index'] = array( 'field_mrn_page_content_rows' => array( 'row-1' => '2', 'row-2' => '1', 'row-3' => 'x' ) );
mrn_base_stack_refill_lazy_saved_rows( 42 );
$rows = $_POST['acf']['field_mrn_page_content_rows'];
mrn_lazy_rows_expect( 'Two' === $rows['row-1']['field_heading'] && 'One' === $rows['row-2']['field_heading'], 'Rows are refilled from the stored position the map gives them.' );
mrn_lazy_rows_expect( ! isset( $rows['row-3']['field_heading'] ), 'A malformed map entry falls back to the row id.' );

// A form whose builder token no longer matches the stored rows is refused before anything is written.
$_SERVER['REQUEST_METHOD'] = 'POST';
function mrn_lazy_rows_stale( array $extra ) {
	$_POST = array_merge( array( 'mrn_lazy_saved_rows' => '1', 'mrn_lazy_saved_rows_nonce' => 'good', 'post_ID' => '42', 'action' => 'editpost' ), $extra );
	try {
		mrn_base_stack_reject_stale_lazy_saved_rows();
		return 'saved';
	} catch ( MRN_Test_Stop $stop ) {
		return $stop->getMessage();
	}
}
$token = mrn_base_stack_lazy_saved_rows_token( $GLOBALS['mrn_test_stored'] );
mrn_lazy_rows_expect( 'saved' === mrn_lazy_rows_stale( array( 'mrn_lazy_saved_rows_state' => array( 'field_mrn_page_content_rows' => $token ) ) ), 'A current form saves.' );
mrn_lazy_rows_expect( 'saved' === mrn_lazy_rows_stale( array() ), 'A form without unopened rows saves.' );
mrn_lazy_rows_expect( 'die' === mrn_lazy_rows_stale( array( 'mrn_lazy_saved_rows_state' => array( 'field_mrn_page_content_rows' => md5( 'old' ) ) ) ), 'A stale native save stops with a message.' );
mrn_lazy_rows_expect( 'json:stale' === mrn_lazy_rows_stale( array( 'mrn_save_in_place' => '1', 'mrn_lazy_saved_rows_state' => array( 'field_mrn_page_content_rows' => md5( 'old' ) ) ) ), 'A stale save in place is answered with an error.' );
mrn_lazy_rows_expect( 'die' === mrn_lazy_rows_stale( array( 'mrn_lazy_saved_rows_state' => array( 'field_unknown' => $token ) ) ), 'An unknown builder is refused.' );
mrn_lazy_rows_expect( 'saved' === mrn_lazy_rows_stale( array( 'mrn_lazy_saved_rows_nonce' => 'bad', 'mrn_lazy_saved_rows_state' => array( 'field_mrn_page_content_rows' => md5( 'old' ) ) ) ), 'An unverified form is left to the native checks.' );

echo "lazy saved rows: ok\n";
