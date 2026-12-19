<?php
/** Verify all three maintenance backup boundaries on a disposable native-updater fixture. */

if ( 'cli' !== PHP_SAPI ) {
	http_response_code( 404 );
	exit;
}

$fixture = sys_get_temp_dir() . '/mrn-maintenance-gates-' . bin2hex( random_bytes( 8 ) );
mkdir( $fixture . '/wp-admin/includes', 0700, true );
mkdir( $fixture . '/wp-includes', 0700 );
mkdir( $fixture . '/plugins/fixture', 0700, true );
define( 'ABSPATH', $fixture . '/' );
define( 'WPINC', 'wp-includes' );
define( 'WP_PLUGIN_DIR', $fixture . '/plugins' );
$installed = "<?php\n/* Plugin Name: Fixture\nVersion: 1.0\n*/\n";
file_put_contents( WP_PLUGIN_DIR . '/fixture/fixture.php', $installed );
foreach ( array( 'plugin.php', 'file.php', 'update.php', 'class-wp-upgrader.php' ) as $name ) {
	file_put_contents( ABSPATH . 'wp-admin/includes/' . $name, '<?php' );
}
foreach ( array( 'index.php', 'wp-activate.php', 'wp-blog-header.php', 'wp-comments-post.php', 'wp-cron.php', 'wp-links-opml.php', 'wp-load.php', 'wp-login.php', 'wp-mail.php', 'wp-settings.php', 'wp-signup.php', 'wp-trackback.php', 'xmlrpc.php' ) as $name ) {
	file_put_contents( ABSPATH . $name, '<?php' );
}
$wp_version = '7.1';
$options = array( 'db_version' => 1, 'stylesheet' => 'fixture', 'template' => 'fixture' );
$transients = array();
$filters = array();
$counters = array( 'proofs' => 0, 'inventory_reads' => 0, 'fixture_downloads' => 0, 'native_updates' => 0, 'replacements' => 0 );
$reject_at = 0;
$scheduled = array();

function wp_unslash( $value ) { return $value; }
function untrailingslashit( $value ) { return rtrim( $value, '/' ); }
function wp_parse_url( $value ) { return parse_url( $value ); }
function home_url( $path = '' ) { return 'https://maintenance-fixture.test' . $path; }
function is_multisite() { return false; }
function get_filesystem_method() { return 'direct'; }
function wp_json_encode( $value, $flags = 0 ) { return json_encode( $value, $flags ); }
function esc_html( $value ) { return htmlspecialchars( $value, ENT_QUOTES, 'UTF-8' ); }
function wp_clean_plugins_cache( $clean ) {}
function wp_clean_themes_cache( $clean ) {}
function wp_get_themes() { return array(); }
function get_plugins() { ++$GLOBALS['counters']['inventory_reads']; return array( 'fixture/fixture.php' => array( 'Version' => '1.0' ) ); }
function is_plugin_active( $slug ) { return true; }
function wp_update_plugins() {}
function get_site_transient( $key ) { return (object) array( 'response' => array( 'fixture/fixture.php' => array( 'new_version' => '1.1', 'package' => 'https://maintenance-fixture.test/package' ) ) ); }
function wp_http_validate_url( $url ) { return 'https://maintenance-fixture.test/package' === $url; }
function wp_tempnam( $name ) { return tempnam( sys_get_temp_dir(), 'mrn-gate-zip-' ); }
function wp_delete_file( $file ) { unlink( $file ); }
function wp_remote_retrieve_response_code( $response ) { return 200; }
function wp_salt( $scheme ) { return $GLOBALS['fixture']; }
function wp_next_scheduled( $hook ) { return $GLOBALS['scheduled'][ $hook ] ?? false; }
function wp_schedule_single_event( $time, $hook ) { $GLOBALS['scheduled'][ $hook ] = $time; return true; }
function wp_cache_delete( $key, $group ) {}
function get_transient( $key ) { return $GLOBALS['transients'][ $key ] ?? false; }
function set_transient( $key, $value, $ttl ) { $GLOBALS['transients'][ $key ] = $value; return true; }
function delete_transient( $key ) { unset( $GLOBALS['transients'][ $key ] ); }
function get_option( $key, $default = false ) { return $GLOBALS['options'][ $key ] ?? $default; }
function update_option( $key, $value, $autoload = false ) { $GLOBALS['options'][ $key ] = $value; return true; }
function add_option( $key, $value, $unused = '', $autoload = false ) { return ! array_key_exists( $key, $GLOBALS['options'] ) && update_option( $key, $value ); }
function delete_option( $key ) { unset( $GLOBALS['options'][ $key ] ); return true; }
function add_filter( $hook, $callback, $priority = 10, $args = 1 ) { $GLOBALS['filters'][ $hook ] = $callback; }
function remove_filter( $hook, $callback, $priority = 10 ) { unset( $GLOBALS['filters'][ $hook ] ); }
function do_action( $hook, ...$args ) {}
function wp_safe_remote_get( $url, $args ) {
	++$GLOBALS['counters']['fixture_downloads'];
	$zip = new ZipArchive();
	$zip->open( $args['filename'], ZipArchive::OVERWRITE );
	$zip->addFromString( 'fixture/fixture.php', "<?php\n/* Plugin Name: Fixture\nVersion: 1.1\n*/\n" );
	$zip->close();
	return array();
}

class WP_Error {
	private $code;
	public function __construct( $code, $message = '' ) { $this->code = $code; }
	public function get_error_code() { return $this->code; }
}
function is_wp_error( $value ) { return $value instanceof WP_Error; }

class Fixture_Database {
	public $options = 'wp_options';
	public function esc_like( $text ) { return $text; }
	public function prepare( $query, ...$args ) { return $query; }
	public function get_var( $query ) { return 1; }
}
$wpdb = new Fixture_Database();

class MRN_Updraft_MainWP_Policy {
	public static function maintenance_backup( $nonce ) {
		++$GLOBALS['counters']['proofs'];
		$local = $GLOBALS['counters']['proofs'] === $GLOBALS['reject_at'];
		// Same nonce and DB scope isolates the required provider and delivery distinctions.
		$provider = $local ? $GLOBALS['fixture_provider'] : 'updraftplus';
		return array( 'provider' => $provider, 'nonce' => $nonce, 'database_only' => true, 'remote_verified' => ! $local );
	}
}

class Fixture_MainWP_Updates {
	public static function enable_pre_auto_rollback_hooking() {}
}
class_alias( Fixture_MainWP_Updates::class, '\\MainWP\\Child\\MainWP_Child_Updates' );

class Automatic_Upgrader_Skin {}
class Plugin_Upgrader {
	public function __construct( $skin ) {}
	public function bulk_upgrade( $slugs, $args ) {
		++$GLOBALS['counters']['native_updates'];
		$reply = ( $GLOBALS['filters']['upgrader_pre_install'] )( true );
		if ( ! is_wp_error( $reply ) ) {
			++$GLOBALS['counters']['replacements'];
		}
		return array( $slugs[0] => $reply );
	}
}
require dirname( __DIR__ ) . '/includes/class-mrn-updraft-mainwp-maintenance.php';

function check_gate( $condition, $message ) {
	if ( ! $condition ) {
		// phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- CLI-only test.
		throw new RuntimeException( $message );
	}
}

function fixture_dispatch( $input ) {
	return MRN_Updraft_MainWP_Maintenance::dispatch( array(), array(
		'function' => 'extra_execution',
		MRN_Updraft_MainWP_Maintenance::REQUEST_KEY => json_encode( $input ),
	) );
}

try {
	$input = array( 'protocol' => 1, 'operation' => 'preflight', 'site_id' => 17, 'site_url' => 'https://maintenance-fixture.test', 'kind' => 'plugin', 'items' => array( array( 'slug' => 'fixture/fixture.php', 'from' => '1.0', 'to' => '1.1' ) ), 'major_overrides' => array(), 'backup_nonce' => 'abcdef123450' );

	foreach ( array( 'mainwp-dashboard-local', 'updraftplus' ) as $fixture_provider ) {
		$counters['proofs'] = 0;
		$reject_at = 1;
		$preview = fixture_dispatch( $input );
		check_gate( false === $preview['success'] && 'child_backup' === $preview['failure']['stage'] && 'backup_unverified' === $preview['failure']['code'], 'Inspection accepted a local-only proof.' );
		check_gate( 1 === $counters['proofs'] && 0 === $counters['inventory_reads'] && 0 === $counters['fixture_downloads'], 'Inspection proceeded beyond the rejected backup.' );
	}

	$fixture_provider = 'mainwp-dashboard-local';
	foreach ( array( 2 => 'backup_expired_before_write', 3 => 'stale_preinstall' ) as $phase => $code ) {
		$input['backup_nonce'] = substr( $input['backup_nonce'], 0, -1 ) . $phase;
		$reject_at = 0;
		$preview = fixture_dispatch( $input );
		check_gate( true === $preview['success'], 'A verified remote Updraft backup did not preserve normal inspection: ' . json_encode( $preview ) );
		$execute = array_merge( $input, array(
			'operation' => 'execute',
			'before' => $preview['data']['before'],
			'packages' => $preview['data']['packages'],
			'plan_sha256' => str_repeat( 'a', 64 ),
			'request_id' => '00000000-0000-4000-8000-00000000000' . $phase,
		) );
		$counters['proofs'] = 0;
		$counters['native_updates'] = 0;
		$reject_at = $phase;
		$result = fixture_dispatch( $execute );
		$first = $result['data']['results'][0] ?? array();
		check_gate( true === $result['success'] && 'partial' === $result['data']['status'] &&
			$code === ( $first['code'] ?? null ) && false === ( $first['replacement_started'] ?? null ),
			'The later gate did not block the local receipt: ' . json_encode( $result ) );
		check_gate( $phase === $counters['proofs'] && $phase - 2 === $counters['native_updates'] && 0 === $counters['replacements'], 'A later gate allowed replacement or was skipped.' );
		check_gate( file_get_contents( WP_PLUGIN_DIR . '/fixture/fixture.php' ) === $installed, 'The fixture install was changed.' );
	}
	echo "Maintenance guard proof passed at inspection, per-item update and native pre-install.\n";
} finally {
	$cache = ( new ReflectionMethod( MRN_Maintenance_Package_Cache::class, 'root' ) )->invoke( null, false );
	if ( is_string( $cache ) ) {
		foreach ( glob( $cache . '/*' ) as $file ) {
			unlink( $file );
		}
		rmdir( $cache );
	}
	$iterator = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $fixture, FilesystemIterator::SKIP_DOTS ), RecursiveIteratorIterator::CHILD_FIRST );
	foreach ( $iterator as $file ) {
		$file->isDir() ? rmdir( $file->getPathname() ) : unlink( $file->getPathname() );
	}
	rmdir( $fixture );
}
