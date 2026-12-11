<?php
// phpcs:ignoreFile -- Standalone hook harness; the real save is covered on the local fixture.
/**
 * Guard when an editor save is answered in place instead of redirecting.
 *
 * Run: php stack/themes/mrn-base-stack/tests/php/save-in-place.php
 *
 * @package mrn-base-stack
 */

class WP_Post {
	public $ID          = 42;
	public $post_type   = 'page';
	public $post_status = 'publish';
}
class MRN_Test_JSON extends Exception {
	public $data;
	public function __construct( $data ) {
		parent::__construct( 'json' );
		$this->data = $data;
	}
}

$GLOBALS['mrn_test_enabled'] = true;
function add_action( ...$args ) {}
function add_filter( ...$args ) {}
function apply_filters( $hook, $value ) {
	return 'mrn_base_stack_save_in_place_enabled' === $hook ? $GLOBALS['mrn_test_enabled'] : $value;
}
function __( $text ) { return $text; }
function wp_unslash( $value ) { return $value; }
function sanitize_text_field( $value ) { return $value; }
function wp_verify_nonce( $nonce, $action ) { return 'good' === $nonce && 'update-post_42' === $action; }
function current_user_can( ...$args ) { return true; }
function get_post( $id ) { return 42 === (int) $id ? new WP_Post() : null; }
function get_post_type_object( $type ) { return (object) array( 'labels' => (object) array( 'item_updated' => 'Page updated.' ) ); }
function is_post_type_viewable( $type ) { return true; }
function get_permalink( $post ) { return 'https://example.test/page/'; }
function wp_revisions_enabled( $post ) { return true; }
function wp_get_post_revisions( $id, $args ) { return array( 7, 8, 9 ); }
function wp_send_json_success( $data ) { throw new MRN_Test_JSON( $data ); }
function wp_send_json_error( $data ) { throw new MRN_Test_JSON( array( 'error' => $data ) ); }
function absint( $value ) { return abs( (int) $value ); }
$GLOBALS['mrn_test_valid']     = true;
$GLOBALS['mrn_test_validated'] = 0;
function acf_validate_save_post() {
	$GLOBALS['mrn_test_validated']++;
	return $GLOBALS['mrn_test_valid'];
}
function acf_get_validation_errors() {
	return $GLOBALS['mrn_test_valid'] ? false : array( array( 'input' => 'acf[field_a]', 'message' => 'Refused.' ) );
}

require dirname( __DIR__, 2 ) . '/inc/editor-save-in-place.php';

function mrn_sip_expect( $condition, $message ) {
	if ( ! $condition ) {
		throw new RuntimeException( $message );
	}
}
function mrn_sip_respond( array $post ) {
	$_POST = $post;
	try {
		return mrn_base_stack_save_in_place_response( 'post.php?post=42&action=edit&message=1', 42 );
	} catch ( MRN_Test_JSON $json ) {
		return $json->data;
	}
}
$location = 'post.php?post=42&action=edit&message=1';

mrn_sip_expect( $location === mrn_sip_respond( array( '_wpnonce' => 'good' ) ), 'A native save keeps its redirect.' );
mrn_sip_expect( $location === mrn_sip_respond( array( 'mrn_save_in_place' => '1', '_wpnonce' => 'bad' ) ), 'An unverified request keeps its redirect.' );
mrn_sip_expect( $location === mrn_sip_respond( array( 'mrn_save_in_place' => '1', '_wpnonce' => 'good', 'mrn_usb_update_and_view' => '1' ) ), 'Update and View keeps its redirect.' );

$GLOBALS['mrn_test_enabled'] = false;
mrn_sip_expect( $location === mrn_sip_respond( array( 'mrn_save_in_place' => '1', '_wpnonce' => 'good' ) ), 'Nothing changes while the feature is off.' );
$GLOBALS['mrn_test_enabled'] = true;

$data = mrn_sip_respond( array( 'mrn_save_in_place' => '1', '_wpnonce' => 'good' ) );
mrn_sip_expect( is_array( $data ), 'A verified in-place save is answered with JSON.' );
mrn_sip_expect( 'Page updated.' === $data['message'] && 'publish' === $data['status'] && $location === $data['location'], 'The answer carries the message, status and native destination.' );
mrn_sip_expect( 3 === $data['revisions'] && 'https://example.test/page/' === $data['viewUrl'], 'The answer carries the revision count and view link.' );

// ACF validation runs inside an in-place save that skipped ACF's own request.
function mrn_sip_validate( array $post ) {
	$_POST                         = $post;
	$GLOBALS['mrn_test_validated'] = 0;
	try {
		mrn_base_stack_save_in_place_validate();
		return 'continue';
	} catch ( MRN_Test_JSON $json ) {
		return $json->data;
	}
}
$marked = array( 'mrn_save_in_place' => '1', 'mrn_save_in_place_validate' => '1', 'action' => 'editpost', 'post_ID' => '42', '_wpnonce' => 'good' );
mrn_sip_expect( 'continue' === mrn_sip_validate( $marked ) && 1 === $GLOBALS['mrn_test_validated'], 'Valid values let the save continue after one validation.' );
$GLOBALS['mrn_test_valid'] = false;
$refused                   = mrn_sip_validate( $marked );
mrn_sip_expect( is_array( $refused ) && 'invalid' === $refused['error']['code'] && 'acf[field_a]' === $refused['error']['errors'][0]['input'], 'Refused values are answered with ACF errors before anything is saved.' );
mrn_sip_expect( 'continue' === mrn_sip_validate( array_diff_key( $marked, array( 'mrn_save_in_place_validate' => 1 ) ) ) && 0 === $GLOBALS['mrn_test_validated'], 'A save that ACF validated in the browser is not validated again here.' );
mrn_sip_expect( 'continue' === mrn_sip_validate( array( '_wpnonce' => 'bad' ) + $marked ) && 0 === $GLOBALS['mrn_test_validated'], 'An unverified request is left to the native checks.' );
mrn_sip_expect( 'continue' === mrn_sip_validate( array( 'action' => 'trash' ) + $marked ) && 0 === $GLOBALS['mrn_test_validated'], 'Only editpost is validated.' );
$GLOBALS['mrn_test_enabled'] = false;
mrn_sip_expect( 'continue' === mrn_sip_validate( $marked ) && 0 === $GLOBALS['mrn_test_validated'], 'Nothing runs while the feature is off.' );
$GLOBALS['mrn_test_enabled'] = true;
$GLOBALS['mrn_test_valid']   = true;

echo "save in place: ok\n";
