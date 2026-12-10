<?php
// phpcs:ignoreFile -- Standalone production-bootstrap contract fixture.
define( 'ABSPATH', __DIR__ );
[ , $environment, $host, $before, $expected ] = $argv;
function wp_get_environment_type() { return $GLOBALS['environment']; }
function home_url() { return 'https://' . $GLOBALS['host']; }
function wp_parse_url( $url, $part ) { return parse_url( $url, $part ); }
if ( 'unset' !== $before ) {
	define( 'MRN_EDITOR_EXPERIENCE_ENABLED', 'true' === $before );
}
require __DIR__ . '/000-mrn-admin-editor-pilot-production.php';
$actual = defined( 'MRN_EDITOR_EXPERIENCE_ENABLED' )
	? ( MRN_EDITOR_EXPERIENCE_ENABLED ? 'true' : 'false' ) : 'unset';
if ( $expected !== $actual ) {
	throw new RuntimeException( "Expected $expected, got $actual" );
}
