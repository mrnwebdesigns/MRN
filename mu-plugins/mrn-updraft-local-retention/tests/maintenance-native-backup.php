<?php
/** Native Kinsta receipt acceptance on the child guard; no network, WordPress database or Updraft state. */

if ( 'cli' !== PHP_SAPI ) {
	http_response_code( 404 );
	exit;
}

$phase = $argv[1] ?? 'driver';

if ( 'driver' === $phase ) {
	// KINSTAMU_VERSION and ABSPATH are constants, so each environment runs in its own process.
	$results = array();
	foreach ( array( 'kinsta', 'no-kinsta-mu', 'wrong-root' ) as $name ) {
		$output = array();
		$code   = 0;
		exec( escapeshellarg( PHP_BINARY ) . ' ' . escapeshellarg( __FILE__ ) . ' ' . escapeshellarg( $name ) . ' 2>&1', $output, $code );
		if ( 0 !== $code ) {
			fwrite( STDERR, implode( PHP_EOL, $output ) . PHP_EOL );
			exit( 1 );
		}
		$results[ $name ] = json_decode( end( $output ), true );
	}
	echo json_encode( array( 'status' => 'pass', 'environments' => $results ) ) . PHP_EOL;
	exit( 0 );
}

if ( 'kinsta' === $phase || 'wrong-root' === $phase ) {
	define( 'KINSTAMU_VERSION', '3.8.0' );
}
if ( 'kinsta' === $phase || 'no-kinsta-mu' === $phase ) {
	define( 'ABSPATH', '/www/fixture_123/public/' );
} elseif ( 'wrong-root' === $phase ) {
	define( 'ABSPATH', '/home/u1/www/fixture.com/public_html/' );
}

class WP_Error {
	private $code;
	public function __construct( $code = '' ) {
		$this->code = $code;
	}
	public function get_error_code() {
		return $this->code;
	}
}
function is_wp_error( $value ) { return $value instanceof WP_Error; }
function wp_normalize_path( $path ) { return str_replace( '\\', '/', $path ); }
function trailingslashit( $value ) { return rtrim( $value, '/\\' ) . '/'; }
function get_option( $key, $default = false ) { $GLOBALS['updraft_reads'][] = $key; return $default; }
$GLOBALS['updraft_reads'] = array();

require dirname( __DIR__ ) . '/includes/class-mrn-updraft-mainwp-policy.php';

$checks = 0;
function native_check( $condition, $label ) {
	global $checks;
	if ( ! $condition ) {
		fwrite( STDERR, 'Native receipt regression: ' . $label . PHP_EOL );
		exit( 1 );
	}
	++$checks;
}

$native = '6b696e73' . str_repeat( 'a1', 16 );
$result = MRN_Updraft_MainWP_Policy::maintenance_backup( $native );

if ( 'kinsta' === $phase ) {
	native_check( is_array( $result ), 'Kinsta-hosted site accepts a native nonce' );
	native_check(
		array(
			'provider'           => 'kinsta',
			'nonce'              => $native,
			'database_only'      => false,
			'remote_verified'    => false,
			'native_environment' => true,
		) === $result,
		'native answer claims no remote proof and no times'
	);
	native_check( array() === $GLOBALS['updraft_reads'], 'native path never reads Updraft state' );
} else {
	native_check( is_wp_error( $result ) && 'mrn_updraft_native_environment_required' === $result->get_error_code(), 'non-Kinsta site refuses a native nonce (' . $phase . ')' );
	native_check( array() === $GLOBALS['updraft_reads'], 'refusal does not fall back to Updraft (' . $phase . ')' );
}

foreach ( array(
	'6b696e73' . str_repeat( 'a', 31 ),
	'6b696e73' . str_repeat( 'a', 33 ),
	'6B696E73' . str_repeat( 'a', 32 ),
	'6b696e74' . str_repeat( 'a', 32 ),
	'6b696e73' . str_repeat( 'g', 32 ),
	'',
) as $index => $bad ) {
	$out = MRN_Updraft_MainWP_Policy::maintenance_backup( $bad );
	native_check( is_wp_error( $out ) && 'mrn_updraft_backup_nonce_invalid' === $out->get_error_code(), 'malformed native-looking nonce ' . $index . ' is not accepted (' . $phase . ')' );
}

native_check( ! MRN_Updraft_MainWP_Policy::is_native_nonce( 'abcdef123456' ), 'an Updraft nonce is never native' );
native_check( ! MRN_Updraft_MainWP_Policy::is_native_nonce( null ), 'a non-string is never native' );

echo json_encode( array( 'phase' => $phase, 'checks' => $checks ) ) . PHP_EOL;
