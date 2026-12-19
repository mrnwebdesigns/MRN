<?php
/**
 * Private WP-CLI entry point for a single enrolled MainWP deployment target.
 *
 * Install outside the web root and invoke through an exact-target, forced
 * command. The enrollment and encrypted-volume attestation come from that
 * Dashboard-side command, never the deployment artifact or JSON request.
 */

use MainWP\Dashboard\MainWP_Backup_Operations as Backups;
use MainWP\Dashboard\MainWP_Backup_Private_Root as PrivateRoot;
use MainWP\Dashboard\MainWP_Backup_Read_Model as BackupReadModel;
use MainWP\Dashboard\MainWP_Backup_Settings as BackupSettings;
use MainWP\Dashboard\MainWP_Backup_Snapshots as Snapshots;
use MainWP\Dashboard\MainWP_DB_Backup as Tasks;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}

function mrn_deploy_snapshot_assert( bool $condition, string $message ): void {
	if ( ! $condition ) {
		throw new RuntimeException( $message ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- Fixed CLI diagnostics supplied by the caller.
	}
}

/** Return the recorded artifact paths, confined to this site's private backup directory. */
function mrn_deploy_snapshot_paths( object $snapshot, string $site_dir ): array {
	$paths = array_column( $snapshot->archives, 'path' );
	mrn_deploy_snapshot_assert( $paths && count( $paths ) === count( $snapshot->archives ), 'Missing archive paths.' );
	if ( ! empty( $snapshot->manifest_path ) ) {
		$paths[] = $snapshot->manifest_path;
	}
	foreach ( $paths as $path ) {
		mrn_deploy_snapshot_assert(
			is_string( $path ) && str_starts_with( $path, $site_dir . '/' )
			&& ! preg_match( '~(?:^|/)\.\.?(?:/|$)~', $path )
			&& ! is_link( $path ) && realpath( dirname( $path ) ) === $site_dir,
			'Archive path is outside the qualified Dashboard backup directory.'
		);
	}
	return array_values( array_unique( $paths ) );
}

function mrn_deploy_snapshot_operation( array $input, string $directory, string $name, string $tombstone, array $binding ): array {
	$site_id = $input['site_id'];
	$task_db = Tasks::instance();
	$catalog = Snapshots::instance();
	$matches = array_values( array_filter( $task_db->get_backup_tasks(), static fn( $row ) => $row->name === $name ) );
	mrn_deploy_snapshot_assert( count( $matches ) <= 1, 'Ambiguous deployment task.' );
	$task = $matches[0] ?? null;
	$deleted_id = get_option( $tombstone, false );
	if ( $deleted_id !== false ) {
		mrn_deploy_snapshot_assert( $input['action'] === 'delete' && (int) $deleted_id === $input['snapshot_id'], 'Deployment snapshot already closed.' );
	}
	if ( ! $task && $deleted_id !== false ) {
		return array( 'status' => 'deleted', 'snapshot_id' => $input['snapshot_id'] );
	}
	if ( ! $task && $input['action'] === 'inspect' ) {
		return array( 'status' => 'missing' );
	}
	if ( ! $task ) {
		mrn_deploy_snapshot_assert( $input['action'] === 'start', 'Deployment task was not found.' );
		mrn_deploy_snapshot_assert( ! is_wp_error( Backups::authorize_site( $site_id, 'add_backup_tasks', 'cli' ) ), 'Backup creation is forbidden.' );
		// A manual task has no computed next run and no remote destinations.
		// The normal Back Up Now path uses the site's scheduled destinations.
		$task = $task_db->add_backup_task( get_current_user_id(), $name, 'manual', 'db', '', (string) $site_id, '', '', '',
			0, 1, 1, 1, 0, 'site', 0, 1, 150, 0 );
		mrn_deploy_snapshot_assert( (bool) $task, 'MainWP could not create the manual backup task.' );
	}
	$task_id = (int) $task->id;
	mrn_deploy_snapshot_assert(
		(int) $task->userid === get_current_user_id() && $task->type === 'db' && $task->schedule === 'manual'
		&& (string) $task->sites === (string) $site_id && empty( $task->groups ) && empty( $task->template )
		&& empty( $task->next_run ) && empty( $task->interval_hours ) && empty( $task->time_of_day )
		&& empty( $task->manual_site_id )
		&& in_array( $task->destinations, array( null, '', '[]' ), true ),
		'MainWP task is outside the local database backup scope.'
	);
	if ( ! (int) $task->last_run && $input['action'] === 'start' ) {
		mrn_deploy_snapshot_assert(
			false !== $task_db->update_backup_task_with_values(
				$task_id, array( 'authorized_sites' => (string) $site_id, 'destinations' => '[]', 'delete_cloud_copies' => 0 )
			),
			'MainWP could not persist the exact task scope.'
		);
		$task = $task_db->get_backup_task_by_id( $task_id );
		mrn_deploy_snapshot_assert( (bool) $task && $task->destinations === '[]' && empty( $task->delete_cloud_copies )
			&& (string) $task->authorized_sites === (string) $site_id, 'MainWP did not persist the local-only task settings.' );
		$result = Backups::run_task( $task_id, 'cli' );
		mrn_deploy_snapshot_assert( ! is_wp_error( $result ), 'MainWP could not start the database snapshot.' );
		$task = $task_db->get_backup_task_by_id( $task_id );
	}
	if ( ! (int) $task->last_run || (int) $task->completed < (int) $task->last_run ) {
		mrn_deploy_snapshot_assert( $input['action'] !== 'delete', 'Deployment backup is still running.' );
		return array( 'status' => (int) $task->last_run ? 'pending' : 'idle' );
	}

	mrn_deploy_snapshot_assert( empty( $task->delete_cloud_copies ) && $task->destinations === '[]',
		'MainWP task no longer has the verified local-only settings.' );
	$snapshot = $input['snapshot_id'] ? $catalog->get_snapshot_by_id( $input['snapshot_id'] ) : $catalog->get_latest_complete( $site_id, $task_id );
	if ( ! $snapshot && ! $input['snapshot_id'] ) {
		return array( 'status' => 'failed' );
	}
	mrn_deploy_snapshot_assert(
		(bool) $snapshot && (int) $snapshot->site_id === $site_id && (int) $snapshot->task_id === $task_id
		&& $snapshot->type === 'db' && empty( $snapshot->parent_id )
		&& (int) $snapshot->created >= max( (int) $task->last_run, $binding['issued_at'] )
		&& (int) $snapshot->created <= time(),
		'Snapshot does not match this deployment task.'
	);
	$snapshot_id = (int) $snapshot->id;
	$paths = mrn_deploy_snapshot_paths( $snapshot, $directory );
	if ( $snapshot->status !== 'pruned' ) {
		$details = BackupReadModel::snapshot_details( $snapshot_id );
		mrn_deploy_snapshot_assert(
			! is_wp_error( $details ) && $snapshot->status === 'complete' && $details['snapshot']['source'] === 'local'
			&& $details['snapshot']['restorable'] === true && $details['snapshot']['offsite']['state'] === 'none'
			&& $details['uploads'] === array() && $details['chain_ids'] === array( $snapshot_id ),
			'MainWP does not have an independent, restorable local database snapshot.'
		);
	}
	if ( $input['action'] !== 'delete' ) {
		mrn_deploy_snapshot_assert( $snapshot->status === 'complete', 'Deployment snapshot is unavailable.' );
		foreach ( $snapshot->archives as $archive ) {
			$path = $archive['path'];
			mrn_deploy_snapshot_assert(
				is_readable( $path ) && is_file( $path ) && (int) $archive['size'] > 0 && filesize( $path ) === (int) $archive['size']
				&& preg_match( '/\A[a-f0-9]{64}\z/', $archive['sha256'] ?? '' ) && hash_file( 'sha256', $path ) === $archive['sha256'],
				'Local database archive integrity verification failed.'
			);
		}
		return array( 'status' => 'complete', 'snapshot_id' => $snapshot_id );
	}
	if ( $snapshot->status !== 'pruned' ) {
		$preview = Backups::preview_delete_snapshot( $site_id, $snapshot_id, false, 'cli' );
		mrn_deploy_snapshot_assert(
			! is_wp_error( $preview ) && $preview['can_proceed'] === true
			&& $preview['would_affect']['snapshot_ids'] === array( $snapshot_id ),
			'MainWP cleanup preview does not match this single snapshot.'
		);
		$result = Backups::delete_snapshot( $site_id, $snapshot_id, array( $snapshot_id ), false, 'cli' );
		mrn_deploy_snapshot_assert( ! is_wp_error( $result ) && $result['status'] === 'complete'
			&& empty( $result['cloud_deletes_queued'] ), 'MainWP could not complete local cleanup.' );
	}
	clearstatcache();
	foreach ( $paths as $path ) {
		mrn_deploy_snapshot_assert( ! file_exists( $path ) && ! is_link( $path ), 'Local archive remains on disk.' );
	}
	mrn_deploy_snapshot_assert( $catalog->get_snapshot_by_id( $snapshot_id )->status === 'pruned', 'Local deletion was not recorded.' );
	mrn_deploy_snapshot_assert( (int) get_option( $tombstone ) === $snapshot_id || add_option( $tombstone, $snapshot_id, '', false ),
		'Could not persist completed cleanup.' );
	$removed = Backups::delete_task( $task_id, false, 'cli' );
	mrn_deploy_snapshot_assert( ! is_wp_error( $removed ) && ! $task_db->get_backup_task_by_id( $task_id ), 'Empty deployment task cleanup is pending.' );
	return array( 'status' => 'deleted', 'snapshot_id' => $snapshot_id );
}

/**
 * Bind a provider-created checkpoint lease to the exact deployment plan and challenge.
 * A late inspection still proves recoverability. It never renews the first-write lease.
 */
function mrn_deploy_snapshot_binding( array $input, string $key, string $root ): ?array {
	$option  = 'mrn_deploy_binding_' . $key;
	$binding = get_option( $option, false );
	if ( $binding === false && $input['action'] === 'start' ) {
		$issued_at = time();
		$binding   = array(
			'plan_sha256' => $input['plan_sha256'],
			'root_sha256' => hash( 'sha256', $root ),
			'issued_at'   => $issued_at,
			'expires_at'  => $issued_at + 900,
		);
		mrn_deploy_snapshot_assert( add_option( $option, $binding, '', false ), 'Could not record the deployment backup binding.' );
	}
	if ( $binding === false && $input['action'] === 'inspect' && $input['snapshot_id'] === null ) {
		return null;
	}
	mrn_deploy_snapshot_assert(
		is_array( $binding ) && ( $binding['plan_sha256'] ?? null ) === $input['plan_sha256']
		&& ( $binding['root_sha256'] ?? null ) === hash( 'sha256', $root )
		&& is_int( $binding['issued_at'] ?? null ) && $binding['issued_at'] > 0
		&& is_int( $binding['expires_at'] ?? null ) && $binding['expires_at'] === $binding['issued_at'] + 900,
		'Checkpoint plan or expiry binding does not match the qualified storage.'
	);
	mrn_deploy_snapshot_assert( $input['action'] !== 'start' || time() < $binding['expires_at'],
		'Checkpoint creation has expired. Inspect the retained recovery evidence.' );
	return array_intersect_key( $binding, array_flip( array( 'issued_at', 'expires_at' ) ) );
}

try {
	$raw   = stream_get_contents( STDIN, 4097 );
	mrn_deploy_snapshot_assert( is_string( $raw ) && strlen( $raw ) <= 4096, 'Invalid deployment backup request size.' );
	$input = json_decode( $raw, true, 8, JSON_THROW_ON_ERROR );
	mrn_deploy_snapshot_assert( is_array( $input ) && count( $input ) === 8
		&& in_array( $input['action'] ?? null, array( 'start', 'inspect', 'delete' ), true )
		&& in_array( $input['purpose'] ?? null, array( 'deploy', 'rollback', 'maintenance' ), true )
		&& is_int( $input['site_id'] ?? null ) && $input['site_id'] > 0
		&& is_string( $input['origin'] ?? null ) && preg_match( '~\Ahttps://[a-z0-9.-]+(?::[0-9]{1,5})?\z~D', $input['origin'] )
		&& is_string( $input['plan_sha256'] ?? null ) && preg_match( '/\A[a-f0-9]{64}\z/', $input['plan_sha256'] )
		&& is_string( $input['challenge'] ?? null ) && preg_match( '/\A[a-f0-9]{32}\z/', $input['challenge'] )
		&& is_string( $input['deployment_id'] ?? null ) && preg_match( '/\A[A-Za-z0-9][A-Za-z0-9_-]{0,95}\z/', $input['deployment_id'] )
		&& array_key_exists( 'snapshot_id', $input )
		&& ( $input['snapshot_id'] === null || ( is_int( $input['snapshot_id'] ) && $input['snapshot_id'] > 0 ) )
		&& ( $input['action'] !== 'delete' || $input['snapshot_id'] !== null )
		&& ( $input['action'] !== 'start' || $input['snapshot_id'] === null ), 'Invalid deployment backup request.' );
	$maintenance = 'maintenance' === $input['purpose'];
	$enrollment  = $maintenance ? 'MRN_MAINWP_MAINTENANCE_' : 'MRN_MAINWP_DEPLOY_';
	if ( $maintenance ) {
		$access = getenv( $enrollment . 'ACCESS' );
		mrn_deploy_snapshot_assert(
			( 'manage' === $access || ( 'inspect' === $access && 'inspect' === $input['action'] ) )
			&& 1 === preg_match( '/\A[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\z/', $input['deployment_id'] ),
			'Maintenance checkpoint operation is outside the authorized route.'
		);
	}
	mrn_deploy_snapshot_assert( get_current_user_id() > 0 && untrailingslashit( home_url() ) === 'https://wpcontrol.mrndev.io'
		&& (string) $input['site_id'] === getenv( $enrollment . 'SITE_ID' )
		&& $input['origin'] === getenv( $enrollment . 'ORIGIN' )
		&& getenv( $enrollment . 'HUMMINGBIRD' ) === '0', 'Dashboard command is restricted to its enrolled target.' );
	$site = Backups::authorize_site( $input['site_id'], 'execute_backups', 'cli' );
	mrn_deploy_snapshot_assert( ! is_wp_error( $site ) && untrailingslashit( $site->url ) === $input['origin']
		&& BackupSettings::is_native_backups_enabled(), 'Exact MainWP site or native backups unavailable.' );
	$root = PrivateRoot::resolve();
	$directory = PrivateRoot::site_path( $input['site_id'] );
	mrn_deploy_snapshot_assert( is_string( $root ) && $root === getenv( $enrollment . 'ENCRYPTED_ROOT' )
		&& realpath( $root ) === rtrim( $root, '/' ) && is_string( $directory )
		&& str_starts_with( $directory, rtrim( $root, '/' ) . '/' ),
		'Dashboard storage has no matching encrypted-volume enrollment.' );
	$storage = PrivateRoot::storage_status();
	mrn_deploy_snapshot_assert( is_array( $storage ) && ( $storage['path'] ?? null ) === $root
		&& in_array( $storage['status'] ?? null, array( 'automatic', 'confirmed' ), true ),
		'MainWP could not verify that the enrolled Dashboard storage is private.' );
	$scope = array_intersect_key( $input, array_flip( array( 'site_id', 'origin', 'deployment_id', 'challenge', 'purpose' ) ) );
	ksort( $scope );
	$key = hash( 'sha256', wp_json_encode( $scope ) );
	$lock = 'mrn-deploy-' . substr( $key, 0, 48 );
	global $wpdb;
	// Serialize creation, inspection and deletion for a challenge, including retries.
	mrn_deploy_snapshot_assert( (int) $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, 0)', $lock ) ) === 1, 'Deployment snapshot operation is busy.' );
	try {
		$binding = mrn_deploy_snapshot_binding( $input, $key, $root );
		$result  = $binding === null
			? array( 'status' => 'missing' )
			: mrn_deploy_snapshot_operation( $input, rtrim( $directory, '/' ), 'MRN deployment ' . $key, 'mrn_deploy_pruned_' . $key, $binding ) + $binding;
	} finally {
		$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', $lock ) );
	}
	echo wp_json_encode( $scope + array( 'plan_sha256' => $input['plan_sha256'] ) + $result ) . "\n";
} catch ( Throwable $error ) {
	WP_CLI::error( 'Deployment snapshot request failed. ' . ( $error instanceof RuntimeException ? $error->getMessage() : 'Check the Dashboard log.' ) );
}
