<?php
/**
 * MainWP 6.5.2 disposable B2 recovery verification via WP-CLI.
 *
 * @package MRNSiteDeploy
 */

namespace MRN\DisposableRecovery;

use MainWP\Dashboard\MainWP_Backup_Private_Root as PrivateRoot;
use MainWP\Dashboard\MainWP_Backup_Settings as Settings;
use MainWP\Dashboard\MainWP_Backup_TestRestore_Sandbox as Sandbox;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit( 1 );
}

require_once __DIR__ . '/bundle.php';

function private_directory( mixed $path ): bool {
	return is_string( $path ) && realpath( $path ) === $path && is_dir( $path )
		&& posix_geteuid() === fileowner( $path ) && 0700 === ( fileperms( $path ) & 0777 );
}

function private_file( mixed $stat ): bool {
	return is_array( $stat ) && 0100600 === ( $stat['mode'] & 0177777 )
		&& posix_geteuid() === $stat['uid'] && 1 === $stat['nlink'];
}

function atomic_write( string $path, string $bytes ): void {
	$tmp    = $path . '.new';
	$stream = fopen( $tmp, 'wb' );
	require_that( false !== $stream, 'workspace_write_failed' );
	try {
		require_that( strlen( $bytes ) === fwrite( $stream, $bytes ) && fflush( $stream ), 'workspace_write_failed' );
	} finally {
		fclose( $stream );
	}
	require_that( rename( $tmp, $path ), 'workspace_write_failed' );
}

function canonical_origin( mixed $value ): string {
	require_that( is_string( $value ) && strlen( $value ) <= 255, 'invalid_origin' );
	// WordPress path installs are outside this origin-only contract.
	require_that( 1 === preg_match( '#\Ahttps://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}/?\z#', $value ), 'invalid_origin' );
	return rtrim( $value, '/' );
}

function read_approval( string $file ): array {
	clearstatcache( true, $file );
	require_that( ! is_link( $file ) && private_file( lstat( $file ) ), 'approval_permissions_refused' );
	$raw = file_get_contents( $file, false, null, 0, 65537 );
	require_that( is_string( $raw ) && strlen( $raw ) <= 65536, 'invalid_approval' );
	$approval = decode( $raw );
	$fields   = array( 'origin', 'site_id', 'snapshot_id', 'chain', 'region', 'bucket', 'expires_at', 'table_prefix', 'files', 'hummingbird' );
	require_that( count( $fields ) === count( $approval ) && ! array_diff( $fields, array_keys( $approval ) ), 'invalid_approval' );
	$approval['origin'] = canonical_origin( $approval['origin'] );
	require_that(
		false === $approval['hummingbird'] && is_int( $approval['site_id'] ) && $approval['site_id'] > 0
			&& is_int( $approval['snapshot_id'] ) && $approval['snapshot_id'] > 0
			&& is_int( $approval['expires_at'] )
			&& is_array( $approval['chain'] ) && array_is_list( $approval['chain'] ) && count( $approval['chain'] ) >= 2 && count( $approval['chain'] ) <= 64
			&& is_string( $approval['region'] ) && 1 === preg_match( '/\A[a-z]{2}-[a-z0-9-]{2,32}-[0-9]{3}\z/', $approval['region'] )
			&& is_string( $approval['bucket'] ) && 1 === preg_match( '/\A[a-z0-9][a-z0-9-]{4,61}[a-z0-9]\z/', $approval['bucket'] )
			&& is_string( $approval['table_prefix'] ) && 1 === preg_match( '/\A[A-Za-z0-9_]{1,48}\z/', $approval['table_prefix'] ),
		'invalid_approval'
	);

	$previous   = 0;
	$site       = $approval['site_id'];
	foreach ( $approval['chain'] as $link ) {
		$id     = $link['id'] ?? null;
		$prefix = $link['prefix'] ?? null;
		require_that(
			is_array( $link ) && 2 === count( $link ) && is_int( $id ) && $id > $previous
				&& is_string( $prefix ) && 1 === preg_match( "#\A$site(?:-[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?)?/$id/\z#", $prefix ),
			'invalid_chain_scope'
		);
		$previous = $id;
	}
	require_that( $approval['snapshot_id'] === $previous, 'terminal_snapshot_mismatch' );
	require_that( is_array( $approval['files'] ) && count( $approval['files'] ) <= 32 && ! array_is_list( $approval['files'] ), 'invalid_file_assertions' );
	$has_hash = false;
	foreach ( $approval['files'] as $path => $expected ) {
		require_that( is_string( $path ) && strlen( $path ) <= 1024 && relative_path( $path ) && ( null === $expected || sha256( $expected ) ), 'invalid_file_assertions' );
		$has_hash = $has_hash || null !== $expected;
	}
	require_that( $has_hash, 'missing_file_checksum_assertion' );
	return array( $approval, hash( 'sha256', $raw ) );
}

function read_secrets(): array {
	require_that( private_file( fstat( STDIN ) ), 'secret_input_permissions_refused' );
	$bytes = stream_get_contents( STDIN, 16385 );
	require_that( is_string( $bytes ) && strlen( $bytes ) <= 16384, 'invalid_secret_input' );
	$input = decode( $bytes );
	require_that( 3 === count( $input ), 'invalid_secret_input' );
	foreach ( array( 'access_key', 'secret_key', 'passphrase' ) as $field ) {
		$value = $input[ $field ] ?? null;
		require_that( is_string( $value ) && '' !== $value && ! preg_match( '/[\x00-\x1f\x7f]/', $value ), 'invalid_secret_input' );
	}
	return $input;
}

/** Check the runtime before reading approval or secrets. */
function recovery_root(): string {
	require_that(
		function_exists( 'posix_geteuid' ) && defined( 'MRN_DISPOSABLE_RECOVERY_ROOT' ) && defined( 'MAINWP_BACKUP_PRIVATE_DIR' )
			&& defined( 'MAINWP_PLUGIN_FILE' ) && '6.5.2' === get_file_data( MAINWP_PLUGIN_FILE, array( 'version' => 'Version' ) )['version'] && 'local' === wp_get_environment_type()
			&& ! is_multisite() && ! WP_DEBUG && defined( 'DISABLE_WP_CRON' ) && DISABLE_WP_CRON
			&& 1 === preg_match( '#\Ahttps?://127\.0\.0\.1(?::[0-9]{1,5})?/?\z#', home_url() )
			&& 1 === preg_match( '#\Ahttps?://127\.0\.0\.1(?::[0-9]{1,5})?/?\z#', site_url() )
			&& 1 === preg_match( '#\A(?:localhost(?::/[A-Za-z0-9_./-]+)?|127\.0\.0\.1(?::[0-9]{1,5})?)\z#', DB_HOST ),
		'disposable_runtime_required'
	);
	$root   = MRN_DISPOSABLE_RECOVERY_ROOT;
	$wp     = rtrim( realpath( ABSPATH ), '/' );
	$native = $root . '/native';
	require_that(
		private_directory( $root ) && private_directory( $native ) && ! str_starts_with( $root . '/', $wp . '/' )
			&& $native === MAINWP_BACKUP_PRIVATE_DIR && '' === Settings::get_test_restore_database()
			&& PrivateRoot::resolve() === $native . '/',
		'private_disposable_root_required'
	);
	return $root;
}

function remove_owned_directory( string $dir ): void {
	if ( ! file_exists( $dir ) && ! is_link( $dir ) ) {
		return;
	}
	require_that( private_directory( $dir ), 'cleanup_directory_refused' );
	// Native extraction can create directory modes other than 0700 inside
	// the owned root. Unlink symlinks without following them.
	$items = new \RecursiveIteratorIterator(
		new \RecursiveDirectoryIterator( $dir, \FilesystemIterator::SKIP_DOTS ),
		\RecursiveIteratorIterator::CHILD_FIRST
	);
	foreach ( $items as $item ) {
		$path = $item->getPathname();
		$ok   = $item->isLink() || ! $item->isDir() ? unlink( $path ) : rmdir( $path );
		require_that( $ok, 'cleanup_files_failed' );
	}
	require_that( rmdir( $dir ), 'cleanup_files_failed' );
	clearstatcache( true, $dir );
	require_that( ! file_exists( $dir ) && ! is_link( $dir ), 'cleanup_files_failed' );
}

function database_exists( string $name ): bool {
	global $wpdb;
	$present = $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = %s', $name ) );
	require_that( in_array( (string) $present, array( '0', '1' ), true ) && '' === $wpdb->last_error, 'scratch_db_readback_failed' );
	return '1' === (string) $present;
}

function clean_scratch( string $journal, string $binding ): void {
	if ( ! is_file( $journal ) ) {
		return;
	}
	$record = decode( (string) file_get_contents( $journal ) );
	$db     = $record['database'] ?? '';
	$token  = $record['token'] ?? '';
	require_that(
		hash_equals( $binding, (string) ( $record['approval'] ?? '' ) )
			&& 1 === preg_match( '/\Amainwp_tr_[a-z0-9]{1,16}\z/', $db ) && DB_NAME !== $db
			&& 1 === preg_match( '/\A[a-z0-9]{1,16}\z/', $token ),
		'scratch_journal_refused'
	);
	$path = PrivateRoot::staging_path( 'test-restore', $token );
	require_that( is_string( $path ) && MAINWP_BACKUP_PRIVATE_DIR . '/test-restore/' . $token . '/' === $path, 'scratch_path_refused' );
	if ( database_exists( $db ) ) {
		global $wpdb;
		// The lease binds a randomly named scratch schema that was absent
		// before activation. DDL is confined to the dedicated local DB server.
		require_that( false !== $wpdb->query( $wpdb->prepare( 'DROP DATABASE %i', $db ) ), 'scratch_db_cleanup_failed' );
	}
	require_that( ! database_exists( $db ), 'scratch_db_cleanup_failed' );
	remove_owned_directory( rtrim( $path, '/' ) );
	remove_owned_directory( rtrim( $path, '/' ) . '-phar' );
	require_that( unlink( $journal ), 'scratch_journal_cleanup_failed' );
}

/** Replay file removals from the archive order inside the native scratch root. */
function apply_tombstones( string $archive, string $root ): int {
	$stream = fopen( $archive, 'rb' );
	require_that( false !== $stream, 'tombstone_read_failed' );
	$count = 0;
	try {
		while ( false !== ( $line = fgets( $stream, 8193 ) ) ) {
			$path = rtrim( $line, "\r\n" );
			if ( '' === $path ) {
				continue;
			}
			require_that( strlen( $path ) <= 4096 && relative_path( $path ), 'tombstone_path_refused' );
			$target = $root . $path;
			$parent = realpath( dirname( $target ) );
			require_that( false === $parent || ( $root === $parent . '/' || str_starts_with( $parent . '/', $root ) ), 'tombstone_path_refused' );
			require_that( ! is_link( $target ), 'tombstone_path_refused' );
			if ( is_file( $target ) ) {
				require_that( $parent === dirname( $target ) && unlink( $target ), 'tombstone_delete_failed' );
				++$count;
			}
		}
		require_that( feof( $stream ), 'tombstone_read_failed' );
	} finally {
		fclose( $stream );
	}
	return $count;
}

function verify_database( Sandbox $sandbox, array $approval ): array {
	global $wpdb;
	// Quote schema and table separately so the query cannot select a table
	// from the Dashboard schema.
	$schema  = $sandbox->db_name();
	$options = $approval['table_prefix'] . 'options';
	$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT option_name, option_value FROM %i.%i WHERE option_name IN (%s,%s)', $schema, $options, 'home', 'siteurl' ), ARRAY_A );
	require_that( '' === $wpdb->last_error && is_array( $rows ) && 2 === count( $rows ), 'database_identity_missing' );
	$values = array_column( $rows, 'option_value', 'option_name' );
	require_that(
		$approval['origin'] === canonical_origin( $values['home'] ?? '' )
			&& $approval['origin'] === canonical_origin( $values['siteurl'] ?? '' ),
		'database_origin_mismatch'
	);
	$tables = $sandbox->table_count();
	require_that( $tables > 0 && $sandbox->has_table_rows(), 'database_empty' );
	return array( 'database_tables' => $tables, 'database_origin_verified' => true );
}

function verify_chain( Bundle $bundle, array $chain, array $approval, string $stage, string $binding ): array {
	// Re-hash every finished artifact before any scratch write.
	foreach ( $bundle->plan( $chain ) as list( , $entry, $path ) ) {
		Bundle::verify_artifact( $entry, $path );
	}
	require_that( time() < $approval['expires_at'], 'approval_expired' );

	$journal = $stage . '/scratch.json';
	$sandbox = new Sandbox();
	$db      = $sandbox->db_name();
	$path    = $sandbox->temp_dir();
	require_that(
		is_string( $path ) && str_starts_with( $path, MAINWP_BACKUP_PRIVATE_DIR . '/test-restore/' )
			&& 1 === preg_match( '/\Amainwp_tr_[a-z0-9]{1,16}\z/', $db ) && $db !== DB_NAME && ! database_exists( $db )
			&& ! file_exists( $path ) && ! is_link( rtrim( $path, '/' ) ),
		'scratch_scope_refused'
	);
	atomic_write( $journal, wp_json_encode( array( 'approval' => $binding, 'database' => $db, 'token' => basename( $path ) ), JSON_THROW_ON_ERROR ) );

	try {
		$sandbox->bring_up();
		$db_file = '';
		$deleted = 0;
		foreach ( $bundle->plan( $chain ) as list( , $entry, $file ) ) {
			switch ( $entry['role'] ) {
				case 'full':
				case 'part':
					$sandbox->extract_files( $file );
					break;
				case 'tombstones':
					$deleted += apply_tombstones( $file, $path );
					break;
				case 'db':
					$db_file = $file;
					break;
			}
		}

		$memory = wp_convert_hr_to_bytes( ini_get( 'memory_limit' ) );
		$cap    = min( 1024 * MB_IN_BYTES, $memory > 0 ? intdiv( $memory, 4 ) : 64 * MB_IN_BYTES );
		require_that( '' !== $db_file && $sandbox->decompressed_sql_dump_bytes( $db_file, $cap ) <= $cap, 'database_dump_size_refused' );
		$sandbox->import_database( $db_file );
		$checks = verify_database( $sandbox, $approval );
		foreach ( $approval['files'] as $name => $expected ) {
			$file = $path . $name;
			if ( null === $expected ) {
				require_that( ! file_exists( $file ) && ! is_link( $file ), 'file_absence_assertion_failed' );
			} else {
				require_that( $file === realpath( $file ) && hash_equals( $expected, $sandbox->sentinel_sha256( $name ) ), 'file_checksum_assertion_failed' );
			}
		}
		$files = $sandbox->temp_file_count();
		require_that( $files > 0, 'file_tree_empty' );
		return $checks + array(
			'files_extracted' => $files,
			'file_assertions' => count( $approval['files'] ),
			'tombstones_applied' => $deleted,
		);
	} finally {
		try {
			$sandbox->tear_down();
		} finally {
			clean_scratch( $journal, $binding );
		}
	}
}

function run( array $args ): array {
	$root = recovery_root();
	require_that( 2 <= count( $args ) && count( $args ) <= 3, 'invalid_command' );
	list( $mode, $name ) = $args;
	require_that( in_array( $mode, array( 'stage', 'verify', 'abort' ), true ) && 1 === preg_match( '/\A[a-z0-9][a-z0-9-]{2,63}\z/', $name ) && 'native' !== $name, 'invalid_command' );
	$budget = $args[2] ?? '240';
	require_that( 1 === preg_match( '/\A[0-9]{1,3}\z/', $budget ) && (int) $budget >= 1 && (int) $budget <= 300 && ( 'stage' === $mode || 2 === count( $args ) ), 'invalid_slice' );

	$job   = $root . '/' . $name;
	$stage = $job . '/stage';
	require_that( private_directory( $job ), 'private_job_required' );
	$lock_path = $job . '/lock';
	require_that( ! is_link( $lock_path ) && ( ! file_exists( $lock_path ) || private_file( lstat( $lock_path ) ) ), 'job_lock_refused' );
	$lock = fopen( $lock_path, 'c+b' );
	require_that( false !== $lock && flock( $lock, LOCK_EX | LOCK_NB ), 'job_busy' );
	try {
		list( $approval, $binding ) = read_approval( $job . '/approval.json' );
		$summary = array( 'approval_sha256' => $binding, 'site_id' => $approval['site_id'], 'snapshot_id' => $approval['snapshot_id'], 'chain' => array_column( $approval['chain'], 'id' ) );
		require_that( 'abort' === $mode || ( time() < $approval['expires_at'] && $approval['expires_at'] <= time() + 7 * DAY_IN_SECONDS ), 'approval_expired_or_out_of_range' );
		if ( ! file_exists( $stage ) && ! is_link( $stage ) ) {
			if ( 'abort' === $mode ) {
				return $summary + array( 'status' => 'aborted', 'cleanup_verified' => true );
			}
			require_that( 'stage' === $mode && mkdir( $stage, 0700 ), 'stage_incomplete' );
			atomic_write( $stage . '/approval.sha256', $binding );
		}
		require_that( private_directory( $stage ), 'private_stage_required' );
		foreach ( new \FilesystemIterator( $stage, \FilesystemIterator::SKIP_DOTS ) as $item ) {
			require_that( ! $item->isLink() && private_file( lstat( $item->getPathname() ) ), 'stage_file_refused' );
		}
		require_that( hash_equals( $binding, (string) file_get_contents( $stage . '/approval.sha256' ) ), 'workspace_approval_changed' );
		$journal = $stage . '/scratch.json';
		if ( 'abort' === $mode ) {
			clean_scratch( $journal, $binding );
			remove_owned_directory( $stage );
			return $summary + array( 'status' => 'aborted', 'cleanup_verified' => true );
		}

		$memory = wp_convert_hr_to_bytes( ini_get( 'memory_limit' ) );
		require_that( $memory < 0 || $memory >= 512 * MB_IN_BYTES, 'recovery_memory_limit_too_low' );
		$deadline = 'stage' === $mode ? min( microtime( true ) + (int) $budget, (float) $approval['expires_at'] ) : null;
		$bundle   = new Bundle( $approval, read_secrets(), $stage );
		$chain    = $bundle->authenticate( $deadline );
		if ( null === $chain ) {
			require_that( time() < $approval['expires_at'], 'approval_expired' );
			return $summary + array( 'status' => 'pending' );
		}
		$summary['manifests_sha256'] = array_column( $chain, 'digest' );
		if ( 'stage' === $mode ) {
			require_that( ! is_file( $journal ), 'scratch_recovery_required' );
			$done = $bundle->stage( $chain, $deadline );
			require_that( time() < $approval['expires_at'], 'approval_expired' );
			return $summary + array( 'status' => $done ? 'staged' : 'pending' );
		}

		clean_scratch( $journal, $binding );
		foreach ( $bundle->plan( $chain ) as list( , , $path ) ) {
			require_that( is_file( $path ), 'stage_incomplete' );
		}
		try {
			$checks = verify_chain( $bundle, $chain, $approval, $stage, $binding );
		} finally {
			if ( ! file_exists( $journal ) ) {
				remove_owned_directory( $stage );
			}
		}
		return $summary + array( 'status' => 'verified', 'checks' => $checks, 'cleanup_verified' => true, 'verified_at' => gmdate( DATE_ATOM ) );
	} finally {
		fclose( $lock );
	}
}

umask( 0077 );
ini_set( 'display_errors', '0' );
ini_set( 'log_errors', '0' );
ini_set( 'zend.exception_ignore_args', '1' );
$old_suppression = $GLOBALS['wpdb']->suppress_errors( true );
ob_start();
try {
	$result = run( $args ?? array() );
} catch ( Refusal $error ) {
	$result = array( 'status' => 'refused', 'code' => $error->getMessage() );
} catch ( \Throwable $error ) {
	$result = array( 'status' => 'failed', 'code' => 'recovery_runtime_failed' );
} finally {
	ob_end_clean();
	$GLOBALS['wpdb']->suppress_errors( $old_suppression );
}
\WP_CLI::line( wp_json_encode( $result, JSON_THROW_ON_ERROR ) );
if ( in_array( $result['status'], array( 'refused', 'failed' ), true ) ) {
	\WP_CLI::halt( 1 );
}
