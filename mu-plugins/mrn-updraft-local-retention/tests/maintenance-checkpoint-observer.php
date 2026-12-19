<?php
/** Disposable HTTP boundary tests for the fixed Dashboard maintenance observer. */

if ( 'cli' !== PHP_SAPI ) {
	http_response_code( 404 );
	exit;
}

define( 'ABSPATH', __DIR__ . '/' );

$case    = $argv[1] ?? 'configured';
$origin  = 'https://observer-fixture.example.test';
$account = 'mrn-fixture-checkpoint-observer';
$secret  = str_repeat( 'a1', 12 );
$grouped = implode( ' ', str_split( $secret, 4 ) );
if ( 'without-enrollment' !== $case ) {
	define( 'MRN_MAINWP_GUARDED_MAINTENANCE_CHILD', array(
		'site_id' => 85,
		'origin' => $origin,
		'hummingbird' => 'excluded' === $case,
		'recovery_qualified' => 'unqualified' !== $case,
		'verifier' => 'mrn_updraft_mainwp_observe_maintenance_checkpoint',
	) );
}
if ( 'without-credential' !== $case ) {
	define( 'MRN_MAINWP_GUARDED_MAINTENANCE_OBSERVER_CREDENTIALS', array(
		'username' => 'invalid-credential' === $case ? $account . ':' : $account,
		'application_password' => $grouped,
	) );
}

class WP_Error {}
function is_wp_error( $value ) { return $value instanceof WP_Error; }
function untrailingslashit( $value ) { return rtrim( $value, '/' ); }
function home_url( $path = '' ) { return $GLOBALS['origin'] . $path; }
function wp_json_encode( $value ) { return json_encode( $value ); }
function wp_remote_retrieve_response_code( $response ) { return $response['status'] ?? null; }
function wp_remote_retrieve_header( $response, $name ) { return $response['headers'][ $name ] ?? ''; }
function wp_remote_retrieve_body( $response ) { return $response['body'] ?? ''; }

$http_calls = array();
$http_response = null;
$throw = false;
function wp_safe_remote_post( $url, $args ) {
	$GLOBALS['http_calls'][] = array( $url, $args );
	if ( $GLOBALS['throw'] ) {
		throw new RuntimeException( 'fixture-private-transport-error' );
	}
	return $GLOBALS['http_response'];
}

require dirname( __DIR__ ) . '/includes/maintenance-checkpoint-observer.php';

function check_observer( $condition, $label ) {
	if ( ! $condition ) {
		// phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- CLI-only disposable assertions.
		throw new RuntimeException( $label );
	}
}

$query = array(
	'action' => 'inspect',
	'site_id' => 85,
	'origin' => $origin,
	'deployment_id' => '00000000-0000-4000-8000-000000000001',
	'challenge' => str_repeat( 'b', 32 ),
	'purpose' => 'maintenance',
	'plan_sha256' => str_repeat( 'a', 64 ),
	'snapshot_id' => 123,
);
if ( 'configured' !== $case ) {
	check_observer( array() === mrn_updraft_mainwp_observe_maintenance_checkpoint( $query ) &&
		array() === $http_calls, 'Incomplete, invalid, or excluded enrollment attempted HTTP.' );
	exit( 0 );
}

$issued = time() - 10;
$proof = array_diff_key( $query, array( 'action' => true ) ) + array(
	'status' => 'complete',
	'issued_at' => $issued,
	'expires_at' => $issued + 900,
);
$success = array(
	'status' => 200,
	'headers' => array( 'content-type' => 'application/json; charset=UTF-8', 'cache-control' => 'no-cache, no-store, must-revalidate' ),
	'body' => json_encode( $proof ),
);
$http_response = $success;
check_observer( mrn_updraft_mainwp_observe_maintenance_checkpoint( $query ) === $proof && 1 === count( $http_calls ), 'An exact fresh response was not verified.' );
list( $url, $args ) = $http_calls[0];
check_observer( 'https://wpcontrol.mrndev.io/wp-json/mrn-mainwp/v1/maintenance-checkpoint-inspect' === $url, 'The observer used the wrong endpoint.' );
check_observer( 0 === $args['redirection'] && true === $args['sslverify'] && 8 === $args['timeout'] &&
	4096 === $args['limit_response_size'] && 'no-store' === $args['headers']['Cache-Control'] &&
	'application/json' === $args['headers']['Content-Type'] && $query === json_decode( $args['body'], true ), 'The HTTP request escaped its fixed transport scope.' );
// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode -- Verify the standard fixture Basic header without printing it.
check_observer( $account . ':' . $secret === base64_decode( substr( $args['headers']['Authorization'], 6 ), true ) &&
	false === strpos( $args['body'], $secret ), 'The exact credential was not confined to the Authorization header.' );

$modified_queries = array(
	$query + array( 'endpoint' => 'https://wrong.example.test' ),
	array_replace( $query, array( 'action' => 'delete' ) ),
	array_replace( $query, array( 'purpose' => 'deploy' ) ),
	array_replace( $query, array( 'site_id' => 86 ) ),
	array_replace( $query, array( 'origin' => 'https://hummingbird.example.test' ) ),
	array_replace( $query, array( 'site_id' => '85' ) ),
	array_replace( $query, array( 'snapshot_id' => 0 ) ),
	array_replace( $query, array( 'deployment_id' => 'wrong' ) ),
	array_replace( $query, array( 'challenge' => 'wrong' ) ),
	array_replace( $query, array( 'plan_sha256' => array() ) ),
);
foreach ( $modified_queries as $bad ) {
	check_observer( array() === mrn_updraft_mainwp_observe_maintenance_checkpoint( $bad ) &&
		1 === count( $http_calls ), 'A malformed, write, or other-target packet attempted HTTP.' );
}

$responses = array(
	new WP_Error(),
	array_replace( $success, array( 'status' => 401 ) ),
	array_replace( $success, array( 'status' => 403 ) ),
	array_replace( $success, array( 'status' => 302 ) ),
	array_replace( $success, array( 'headers' => array( 'content-type' => 'text/html', 'cache-control' => 'no-store' ) ) ),
	array_replace( $success, array( 'headers' => array( 'content-type' => 'application/json', 'cache-control' => 'public, max-age=300' ) ) ),
	array_replace( $success, array( 'body' => '{invalid' ) ),
	array_replace( $success, array( 'body' => str_repeat( ' ', 4096 ) . $success['body'] ) ),
	array_replace( $success, array( 'body' => json_encode( array( 'data' => $proof ) ) ) ),
);
foreach ( array(
	'site_id' => 86, 'origin' => 'https://other.example.test', 'deployment_id' => '00000000-0000-4000-8000-000000000002',
	'challenge' => str_repeat( 'c', 32 ), 'purpose' => 'deploy', 'plan_sha256' => str_repeat( 'd', 64 ),
	'snapshot_id' => 124, 'status' => 'pending', 'expires_at' => $issued + 901, 'files' => array(),
) as $field => $value ) {
	$responses[] = array_replace( $success, array( 'body' => json_encode( array_replace( $proof, array( $field => $value ) ) ) ) );
}
foreach ( array( time() + 30, time() - 901 ) as $unusable ) {
	$responses[] = array_replace( $success, array( 'body' => json_encode( array_replace( $proof, array(
		'issued_at' => $unusable,
		'expires_at' => $unusable + 900,
	) ) ) ) );
}
foreach ( $responses as $http_response ) {
	check_observer( array() === mrn_updraft_mainwp_observe_maintenance_checkpoint( $query ), 'An unauthorized, cached, altered, oversized, or stale response was accepted.' );
}
$throw = true;
ob_start();
$unverified = mrn_updraft_mainwp_observe_maintenance_checkpoint( $query );
$printed = ob_get_clean();
check_observer( array() === $unverified && '' === $printed, 'Transport failure exposed provider details.' );

foreach ( array( 'without-enrollment', 'without-credential', 'invalid-credential', 'excluded', 'unqualified' ) as $scenario ) {
	$exit = 1;
	passthru( escapeshellarg( PHP_BINARY ) . ' ' . escapeshellarg( __FILE__ ) . ' ' . escapeshellarg( $scenario ), $exit );
	check_observer( 0 === $exit, 'Protected enrollment regression: ' . $scenario );
}
echo "Guarded maintenance observer transport, enrollment, and exact receipt tests passed.\n";
