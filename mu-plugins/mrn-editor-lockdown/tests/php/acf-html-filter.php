<?php
// phpcs:ignoreFile -- Standalone ACF save-order harness; real parsing is covered by tests/runtime/editor-roles.php.
/**
 * Run: php mu-plugins/mrn-editor-lockdown/tests/php/acf-html-filter.php
 *
 * @package MRNEditorLockdown
 */

define( 'ABSPATH', __DIR__ );

$GLOBALS['hooks'] = array();
function add_filter( $hook, $callback, $priority = 10 ) { $GLOBALS['hooks'][ $hook ][ $priority ][] = $callback; ksort( $GLOBALS['hooks'][ $hook ] ); }
function add_action( ...$args ) { add_filter( ...$args ); }
function apply_filters( $hook, $value ) {
	foreach ( $GLOBALS['hooks'][ $hook ] ?? array() as $callbacks ) {
		foreach ( $callbacks as $callback ) { $value = $callback( $value ); }
	}
	return $value;
}
function do_action( $hook, $value ) { apply_filters( $hook, $value ); }
function map_deep( $value, $callback ) { return is_array( $value ) ? array_map( static function ( $item ) use ( $callback ) { return map_deep( $item, $callback ); }, $value ) : $callback( $value ); }
function wp_slash( $value ) { return map_deep( $value, static function ( $item ) { return is_string( $item ) ? addslashes( $item ) : $item; } ); }
function wp_unslash( $value ) { return map_deep( $value, static function ( $item ) { return is_string( $item ) ? stripslashes( $item ) : $item; } ); }
function wp_kses_normalize_entities( $value ) { return preg_replace( '/&(?!\w+;)/', '&amp;', $value ); }
// Damages slashed attributes and bare &region= as the WordPress 7.2 parser does.
function wp_kses_post( $value ) {
	$value = preg_replace( '#<script.*?</script>#s', '', (string) $value );
	return str_replace( array( '=\\"', '&region' ), array( '="&quot;', '&reg;ion' ), $value );
}
function wp_kses_post_deep( $value ) { return map_deep( $value, 'wp_kses_post' ); }

function check( $expected, $actual, $message ) {
	if ( $expected !== $actual ) { throw new RuntimeException( $message . ' (actual: ' . json_encode( $actual ) . ')' ); }
}

// The order of acf_save_post() in ACF 6.8.7 to 6.8.12.
function save( $submitted, $allowed ) {
	$_POST['acf'] = wp_slash( $submitted );
	if ( ! apply_filters( 'acf/allow_unfiltered_html', $allowed ) ) {
		$_POST['acf'] = wp_kses_post_deep( $_POST['acf'] );
	}
	do_action( 'acf/save_post', 42 );
	return wp_unslash( $_POST['acf'] );
}

$submitted = array(
	'class'    => '<span class="two words">x</span>',
	'https'    => '<a href="https://example.com/x/">x</a>',
	'relative' => '<a href="/about/">x</a>',
	'image'    => '<img alt="A b" src="https://example.com/a.jpg">',
	'script'   => '<p>Safe</p><script>alert(1)</script>',
	'url'      => 'https://example.com/?a=1&region=2',
	'path'     => 'C:\\files "quoted"',
	'rows'     => array( 'row-0' => array( 'nested' => '<em class="deep">x</em>' ) ),
);

check( false, $submitted['class'] === wp_unslash( wp_kses_post( wp_slash( $submitted['class'] ) ) ), 'The harness must reproduce the fault.' );

require __DIR__ . '/../../includes/acf-html-filter.php';

$expected           = $submitted;
$expected['script'] = '<p>Safe</p>';
$expected['url']    = 'https://example.com/?a=1&amp;region=2';
check( $expected, save( $submitted, false ), 'Restricted saves keep allowed HTML and drop scripts.' );
check( $submitted, save( $submitted, true ), 'Administrator saves stay unfiltered.' );

// A permission check outside a save must not replay into a later trusted save.
$_POST['acf'] = wp_slash( array( 'class' => 'stale' ) );
apply_filters( 'acf/allow_unfiltered_html', false );
check( $submitted, save( $submitted, true ), 'An earlier permission check does not affect a later save.' );

// ACF 6.8.13.1 and newer filter correctly themselves.
if ( ! function_exists( '_acf_kses_post_deep_slashed' ) ) {
	function _acf_kses_post_deep_slashed( $value ) { return $value; }
}
$_POST['acf'] = 'submitted';
apply_filters( 'acf/allow_unfiltered_html', false );
$_POST['acf'] = 'filtered by ACF';
do_action( 'acf/save_post', 42 );
check( 'filtered by ACF', $_POST['acf'], 'The bridge stands down when ACF has its own fix.' );

echo "ACF HTML filter: passed\n";
