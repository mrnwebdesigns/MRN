<?php
/**
 * Local contract tests for authenticated Updraft manual opt-in and rollback.
 */

define( 'ABSPATH', __DIR__ . '/' );
define( 'MRN_UPDRAFT_MANUAL_ONLY_ENROLLMENT', array(
	'site_id' => 90,
	'origin' => 'https://example.test',
	'pnp' => true,
	'hosting_provider' => 'cloudpanel',
	'hummingbird' => false,
	'quality_db_only' => false,
	'replacement_qualified' => true,
) );

class WP_Error {
	private $code;
	public function __construct( $code ) { $this->code = $code; }
	public function get_error_code() { return $this->code; }
}
class UpdraftPlus_Backup_History {}
class UpdraftPlus_Storage_Methods_Interface {}
class Manual_Only_Test_Updraft {
	public function schedule_backup( $interval ) { wp_schedule_event( time() + 300, $interval, 'updraft_backup' ); }
	public function schedule_backup_database( $interval ) { wp_schedule_event( time() + 300, $interval, 'updraft_backup_database' ); }
}
$updraftplus = new Manual_Only_Test_Updraft();

$origin = 'https://example.test';
$events = array();
$options = array();
$filters = array();
$changed = array();
function home_url( $path = '' ) { return $GLOBALS['origin'] . $path; }
function wp_parse_url( $url, $component ) { return parse_url( $url, $component ); }
function is_multisite() { return false; }
function wp_json_encode( $value ) { return json_encode( $value ); }
function wp_unslash( $value ) { return $value; }
function is_wp_error( $value ) { return $value instanceof WP_Error; }
function add_filter( $hook, $callback, $priority = 10, $args = 1 ) { $GLOBALS['filters'][ $hook ][] = $callback; }
function add_action( ...$input ) { add_filter( ...$input ); }
function get_option( $key, $default = false ) { return $GLOBALS['options'][ $key ] ?? $default; }
function update_option( $key, $value, $autoload = null ) {
	foreach ( $GLOBALS['filters'][ 'pre_update_option_' . $key ] ?? array() as $func ) {
		$value = $func( $value, get_option( $key ) );
	}
	$GLOBALS['options'][ $key ] = $value;
	$GLOBALS['changed'][] = $key;
	return true;
}
function add_option( $key, $value, $unused = '', $autoload = null ) {
	return array_key_exists( $key, $GLOBALS['options'] ) ? false : update_option( $key, $value, $autoload );
}
function delete_option( $key ) { unset( $GLOBALS['options'][ $key ] ); return true; }
function _get_cron_array() { return $GLOBALS['events']; }
function wp_unschedule_hook( $hook ) {
	foreach ( $GLOBALS['events'] as &$event ) { unset( $event[ $hook ] ); }
}
function wp_next_scheduled( $hook ) {
	foreach ( _get_cron_array() as $time => $hooks ) { if ( isset( $hooks[ $hook ] ) ) { return $time; } }
	return false;
}
function wp_clear_scheduled_hook( $hook ) { wp_unschedule_hook( $hook ); }
function wp_timezone() { return new DateTimeZone( 'UTC' ); }
function wp_schedule_event( $time, $schedule, $hook ) {
	if ( $GLOBALS['fail_schedule'] ?? false ) {
		return false;
	}
	$GLOBALS['events'][ $time ][ $hook ] = array();
	return true;
}
function sanitize_key( $key ) { return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( $key ) ); }

require dirname( __DIR__ ) . '/mrn-updraft-local-retention.php';

function check( $condition, $message ) {
	if ( ! $condition ) {
		fwrite( STDERR, $message . "\n" );
		exit( 1 );
	}
}

function request( $operation, $payload, $id = null ) {
	return MRN_Updraft_MainWP_Policy::dispatch( array(), array(
		'function' => 'extra_execution',
		MRN_Updraft_MainWP_Policy::REQUEST_KEY => wp_json_encode( array(
			'protocol' => 1, 'operation' => $operation, 'expected_host' => wp_parse_url( home_url( '/' ), PHP_URL_HOST ),
			'request_ref' => $id, 'payload' => $payload,
		) ),
	) );
}

function payload( $target, $plan, $id, $purpose ) {
	return $target + array(
		'as_of' => $plan['as_of'],
		'plan_sha256' => $plan['plan_sha256'],
		'backup_checkpoint' => $target + array(
			'deployment_id' => $id, 'challenge' => str_repeat( 'a', 32 ), 'purpose' => $purpose,
			'plan_sha256' => $plan['plan_sha256'], 'status' => 'complete', 'snapshot_id' => 100,
			'issued_at' => time(), 'expires_at' => time() + 120,
		),
	);
}

$options = array(
	'updraft_interval' => 'daily',
	'updraft_interval_database' => 'daily',
	'updraft_delete_local' => '1',
	'updraft_service' => 's3',
	'updraft_s3' => array( 'version' => 1, 'settings' => array( 's-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' => array( 'instance_enabled' => '1', 'path' => 'fixture/path' ) ) ),
);
$legacy = $options;
$target = array( 'site_id' => 90, 'origin' => $origin );
$id = '00000000-0000-4000-8000-000000000001';
check( ! MRN_Updraft_Manual_Only::active() && ! defined( 'UPDRAFTPLUS_NOAUTOBACKUPS' ), 'Source installation changed an unmanaged site.' );
$wrong = request( 'preview_manual_only', array( 'site_id' => 91, 'origin' => $origin ) );
check( empty( $wrong['ok'] ), 'Wrong site was admitted.' );
$origin = 'https://hummingbird.test';
$excluded = request( 'preview_manual_only', array( 'site_id' => 90, 'origin' => $origin ) );
check( empty( $excluded['ok'] ), 'Hummingbird was admitted.' );
$origin = $target['origin'];
$events = array( time() + 3600 => array( 'updraft_backup_resume' => array() ) );
check( empty( request( 'preview_manual_only', $target )['ok'] ), 'Running backup was admitted.' );
$when = time() + 3600;
$events = array( $when => array( 'updraft_backup' => array(), 'updraft_backup_database' => array(), MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK => array(), 'maintenance_nonbackup' => array() ) );
$options['updraft_s3'] = array( 'settings' => $legacy['updraft_s3']['settings'] );
check( empty( request( 'preview_manual_only', $target )['ok'] ), 'Native unversioned option migration was admitted.' );
$options['updraft_s3'] = array( 'version' => 1, 'settings' => array( 'fixture' => array( 'instance_enabled' => '1' ) ) );
check( empty( request( 'preview_manual_only', $target )['ok'] ), 'An unstable storage instance ID was admitted.' );
$options['updraft_s3'] = array();
check( empty( request( 'preview_manual_only', $target )['ok'] ), 'S3 was selected without a destination.' );
$options['updraft_s3'] = $legacy['updraft_s3'];
$preview = request( 'preview_manual_only', $target );
check( ! empty( $preview['ok'] ), 'Protected preview failed.' );
$plan = $preview['data'];
$write = payload( $target, $plan, $id, 'deploy' );
$bad = $write;
$bad['backup_checkpoint']['origin'] = 'https://different.test';
check( empty( request( 'enable_manual_only', $bad, $id )['ok'] ), 'Cross-origin checkpoint was accepted.' );
check( ! MRN_Updraft_Manual_Only::active() && $options['updraft_service'] === 's3', 'A blocked checkpoint changed settings.' );
$second = '00000000-0000-4000-8000-000000000002';
$bad = payload( $target, $plan, $second, 'deploy' );
$bad['backup_checkpoint']['expires_at'] = time() - 1;
check( empty( request( 'enable_manual_only', $bad, $second )['ok'] ), 'Expired checkpoint was accepted.' );
$wrong_request = '00000000-0000-4000-8000-000000000005';
$bad = payload( $target, $plan, $wrong_request, 'deploy' );
$bad['backup_checkpoint']['deployment_id'] = $id;
check( empty( request( 'enable_manual_only', $bad, $wrong_request )['ok'] ), 'Checkpoint from another request was accepted.' );
$wrong_plan = '00000000-0000-4000-8000-000000000006';
$bad = payload( $target, $plan, $wrong_plan, 'deploy' );
$bad['backup_checkpoint']['plan_sha256'] = str_repeat( 'c', 64 );
check( empty( request( 'enable_manual_only', $bad, $wrong_plan )['ok'] ), 'Checkpoint for another plan was accepted.' );
$success = '00000000-0000-4000-8000-000000000003';
$write = payload( $target, $plan, $success, 'deploy' );
$result = request( 'enable_manual_only', $write, $success );
check( ! empty( $result['ok'] ) && 'manual_only' === $result['data']['status'], 'Manual-only transition failed.' );
check( 'manual' === $options['updraft_interval'] && 'manual' === $options['updraft_interval_database'] && array() === $options['updraft_service'], 'Unexpected mode settings.' );
check( '0' === $options['updraft_s3']['settings']['s-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']['instance_enabled'] && 'fixture/path' === $options['updraft_s3']['settings']['s-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']['path'], 'Destination evidence was changed or reenabled.' );
check( array( 'maintenance_nonbackup' => array() ) === $events[ $when ], 'Transition did not target only routine events.' );
check( $result === request( 'enable_manual_only', $write, $success ), 'Verified response was not idempotent.' );
check( empty( request( 'preview_policy', array( 'migrate_prefix' => false ) )['ok'] ), 'Old policy writer could re-enable the mode.' );
$writes = count( $changed );
mrn_updraft_backup_policy_enforce_settings();
mrn_updraft_local_retention_repair_backup_schedules();
mrn_updraft_local_retention_schedule_cleanup();
check( count( $changed ) === $writes, 'The policy re-enforced settings.' );
check( false === MRN_Updraft_Manual_Only::schedule( null, (object) array( 'hook' => 'updraft_backup' ) ), 'A routine event was accepted.' );
check( null === MRN_Updraft_Manual_Only::schedule( null, (object) array( 'hook' => 'updraft_backup_resume' ) ), 'A manual resume was blocked.' );
update_option( 'updraft_service', 's3' );
check( array() === $options['updraft_service'], 'A stale settings update re-enabled remote storage.' );
check( '0' === $options['updraft_delete_local'], 'Opt-in did not override legacy local archive deletion.' );
update_option( 'updraft_delete_local', '1' );
check( '0' === $options['updraft_delete_local'], 'A stale settings update re-enabled emergency archive deletion.' );
$disabled_storage = $options['updraft_s3'];
update_option( 'updraft_s3', array( 'version' => 1, 'settings' => array( 's-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' => array( 'instance_enabled' => '1' ) ) ) );
check( $disabled_storage === $options['updraft_s3'], 'A manual-mode write changed enrolled provider identities.' );
MRN_Updraft_Manual_Only::init();
check( defined( 'UPDRAFTPLUS_NOAUTOBACKUPS' ) && true === UPDRAFTPLUS_NOAUTOBACKUPS, 'Automatic pre-update Updraft protection was not toggled.' );
$preview = request( 'preview_manual_only_rollback', $target );
check( ! empty( $preview['ok'] ), 'Protected rollback preview failed.' );
$failed_rollback = '00000000-0000-4000-8000-000000000007';
$fail_schedule = true;
$failed = request( 'rollback_manual_only', payload( $target, $preview['data'], $failed_rollback, 'rollback' ), $failed_rollback );
check( empty( $failed['ok'] ) && MRN_Updraft_Manual_Only::active() && array() === $options['updraft_service'] &&
	'0' === $options['updraft_s3']['settings']['s-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']['instance_enabled'], 'Failed rollback did not retain local-only state.' );
$fail_schedule = false;
$preview = request( 'preview_manual_only_rollback', $target );
check( ! empty( $preview['ok'] ), 'Failed rollback did not retain a retryable preview.' );
$rollback = '00000000-0000-4000-8000-000000000004';
$result = request( 'rollback_manual_only', payload( $target, $preview['data'], $rollback, 'rollback' ), $rollback );
check( ! empty( $result['ok'] ) && 'legacy_policy_restored' === $result['data']['status'], 'Rollback failed.' );
check( ! MRN_Updraft_Manual_Only::active() && array_intersect_key( $options, $legacy ) === $legacy, 'Rollback failed to restore the original settings.' );
$options['updraft_s3'] = array();
$options['updraft_service'] = array();
$empty_enable = '00000000-0000-4000-8000-000000000008';
$preview = request( 'preview_manual_only', $target );
check( ! empty( $preview['ok'] ), 'No-destination preview failed.' );
$result = request( 'enable_manual_only', payload( $target, $preview['data'], $empty_enable, 'deploy' ), $empty_enable );
check( ! empty( $result['ok'] ) && array( 'version' => 1, 'settings' => array() ) === $options['updraft_s3'], 'No-destination transition let Updraft generate an instance.' );
$empty_rollback = '00000000-0000-4000-8000-000000000009';
$preview = request( 'preview_manual_only_rollback', $target );
check( ! empty( $preview['ok'] ), 'No-destination rollback preview failed.' );
$result = request( 'rollback_manual_only', payload( $target, $preview['data'], $empty_rollback, 'rollback' ), $empty_rollback );
check( ! empty( $result['ok'] ) && array() === $options['updraft_s3'] && array() === $options['updraft_service'], 'No-destination rollback did not restore the empty state.' );
echo "Updraft manual-only opt-in, exclusion, checkpoint, schedule and rollback tests passed.\n";
