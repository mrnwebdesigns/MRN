<?php // phpcs:ignore WordPress.Files.FileName.InvalidClassFileName -- Fixed nonproduct fixture entrypoint, never a plugin autoloader.
/**
 * Owned disposable MainWP task driver and generic-cron loopback refusal.
 *
 * This is fixture infrastructure, never an ability or a recovery receipt.
 *
 * @package MRN_Enhanced_MCP_Fixtures
 */

// phpcs:disable WordPress.WP.CapitalPDangit.MisspelledInText -- The lowercase wordpress database name is an exact fixture identity, not prose.
// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_fopen, WordPress.WP.AlternativeFunctions.file_system_operations_fread, WordPress.WP.AlternativeFunctions.file_system_operations_fclose -- Descriptor-bound custody checks require native streams; WP_Filesystem cannot bind fstat and reads to one descriptor.

defined( 'ABSPATH' ) || exit;

if ( '1' !== getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) || ! function_exists( 'wp_get_environment_type' ) || 'local' !== wp_get_environment_type() || ! function_exists( 'home_url' ) || ! function_exists( 'site_url' ) || 'https://wpcontrol.mrndev.io' !== home_url() || 'https://wpcontrol.mrndev.io' !== site_url() || ! defined( 'DB_NAME' ) || 'wordpress' !== DB_NAME || ! defined( 'DISABLE_WP_CRON' ) || true !== DISABLE_WP_CRON ) {
	return false;
}

if ( ! class_exists( 'MRN_Seopress_Native_Task_Progress', false ) ) {
	/** Contain the existing native engine; do not replace it. */
	final class MRN_Seopress_Native_Task_Progress {
		const ORIGIN = 'https://wpcontrol.mrndev.io';
		const CHILD  = 'https://child.fixture.example.invalid';
		const LIMIT  = 8388608;

		/** Recheck request-local fixture ownership. */
		private static function owned() {
			return '1' === getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) && 'local' === wp_get_environment_type() && self::ORIGIN === home_url() && self::ORIGIN === site_url() && defined( 'DB_NAME' ) && 'wordpress' === DB_NAME && defined( 'DISABLE_WP_CRON' ) && true === DISABLE_WP_CRON;
		}

		/**
		 * Fixed refusal without exception contents.
		 *
		 * @param bool $value Mandatory condition.
		 * @throws RuntimeException For any refused fixture condition.
		 */
		private static function require_true( $value ) {
			if ( ! $value ) {
				throw new RuntimeException( 'SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED' );
			}
		}

		/** Install before any requested backup starts, in both Dashboard HTTP and CLI. */
		public static function install() {
			self::require_true( self::owned() && function_exists( 'add_filter' ) && class_exists( 'WP_Error' ) );
			add_filter( 'pre_http_request', array( self::class, 'refuse_cron_loopback' ), PHP_INT_MAX, 3 );
			self::blocker_is_final();
			return true;
		}

		/** Refuse a later callback that could overwrite the genuine HTTP error. */
		private static function blocker_is_final() {
			global $wp_filter;
			self::require_true( PHP_INT_MAX === has_filter( 'pre_http_request', array( self::class, 'refuse_cron_loopback' ) ) );
			$hook = $wp_filter['pre_http_request'] ?? null;
			self::require_true( $hook instanceof WP_Hook && isset( $hook->callbacks[ PHP_INT_MAX ] ) );
			$callbacks = $hook->callbacks[ PHP_INT_MAX ];
			$last      = end( $callbacks );
			self::require_true( is_array( $last ) && ( $last['function'] ?? null ) === array( self::class, 'refuse_cron_loopback' ) && 3 === ( $last['accepted_args'] ?? null ) );
		}

		/**
		 * Return a real HTTP error for only the owned Dashboard generic cron URL.
		 *
		 * @param mixed  $preempt Existing preemptive result.
		 * @param array  $arguments Original HTTP arguments, never inspected.
		 * @param string $url Original destination, never logged.
		 */
		public static function refuse_cron_loopback( $preempt, $arguments, $url ) {
			unset( $arguments );
			if ( ! self::owned() || ! is_string( $url ) || strlen( $url ) > 4096 || preg_match( '/[^\x21-\x7e]/', $url ) ) {
				return $preempt;
			}
			$parts = wp_parse_url( $url );
			if ( ! is_array( $parts ) || 'https' !== strtolower( $parts['scheme'] ?? '' ) || 'wpcontrol.mrndev.io' !== strtolower( $parts['host'] ?? '' ) || '/wp-cron.php' !== ( $parts['path'] ?? null ) || ( isset( $parts['port'] ) && 443 !== $parts['port'] ) ) {
				return $preempt;
			}
			self::blocker_is_final();
			return new WP_Error( 'mrn_fixture_generic_cron_blocked', 'Generic cron loopback is disabled in this owned fixture.' );
		}

		/**
		 * Canonical JSON of a flat, typed binding; no source or secret values leave.
		 *
		 * @param array $value Validated binding.
		 */
		private static function binding_json( $value ) {
			self::require_true( is_array( $value ) );
			ksort( $value, SORT_STRING );
			$json = wp_json_encode( $value, JSON_UNESCAPED_SLASHES );
			self::require_true( is_string( $json ) && strlen( $json ) <= 4096 );
			return $json;
		}

		/**
		 * Validate the existing captured operation/actor binding plus native nonce.
		 *
		 * @param array $input Fixed private caller input.
		 */
		private static function input( $input ) {
			$base = array( 'site_id', 'site_url', 'operation_id', 'digest', 'target_id', 'sentinel_id', 'oauth_subject_sha256', 'google_subject_sha256' );
			self::require_true( is_array( $input ) && count( $input ) === 10 && ! array_diff( array_keys( $input ), array_merge( $base, array( 'nonce', 'snapshot_sha256' ) ) ) );
			foreach ( array( 'site_id', 'target_id', 'sentinel_id' ) as $key ) {
				self::require_true( is_int( $input[ $key ] ) && $input[ $key ] > 0 && $input[ $key ] <= 9007199254740991 );
			}
			self::require_true( $input['target_id'] !== $input['sentinel_id'] && self::CHILD === $input['site_url'] );
			self::require_true( is_string( $input['operation_id'] ) && preg_match( '/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D', $input['operation_id'] ) );
			foreach ( array( 'digest', 'oauth_subject_sha256', 'google_subject_sha256', 'snapshot_sha256' ) as $key ) {
				self::require_true( is_string( $input[ $key ] ) && preg_match( '/^[a-f0-9]{64}$/D', $input[ $key ] ) );
			}
			self::require_true( is_string( $input['nonce'] ) && preg_match( '/^[a-f0-9]{12}$/D', $input['nonce'] ) );
			return array_intersect_key( $input, array_flip( $base ) );
		}

		/**
		 * Read only the exact private capture, binding descriptor identity before bytes.
		 *
		 * @param string $directory Fixed private directory.
		 * @param string $name Exact operation-derived filename.
		 * @param string $sha256 Expected captured bytes hash.
		 */
		private static function private_snapshot( $directory, $name, $sha256 ) {
			self::require_true( is_string( $directory ) && '/' === substr( $directory, 0, 1 ) && is_string( $name ) && preg_match( '/^seopress-preimage-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.json$/D', $name ) && function_exists( 'posix_geteuid' ) );
			$path = $directory . '/' . $name;
			clearstatcache( true, $path );
			// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Fixed private-path failures become the closed refusal below.
			$parent = @lstat( $directory );
			// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Never emit an operation-bearing private path in a warning.
			$before = @lstat( $path );
			self::require_true( is_array( $parent ) && is_array( $before ) && is_dir( $directory ) && ! is_link( $directory ) && ! is_link( dirname( $directory ) ) && 0700 === ( $parent['mode'] & 0777 ) && posix_geteuid() === $parent['uid'] && is_file( $path ) && ! is_link( $path ) && 0600 === ( $before['mode'] & 0777 ) && 1 === $before['nlink'] && $before['uid'] === $parent['uid'] && $before['size'] > 0 && $before['size'] <= self::LIMIT );
			// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Descriptor failure is explicitly refused without logging the path.
			$stream = @fopen( $path, 'rb' );
			self::require_true( is_resource( $stream ) );
			$keys = array( 'dev', 'ino', 'mode', 'nlink', 'uid', 'gid', 'size', 'mtime', 'ctime' );
			try {
				$opened = fstat( $stream );
				clearstatcache( true, $path );
				// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Refuse a removed or swapped path before any read.
				$current = @lstat( $path );
				self::require_true( is_array( $opened ) && is_array( $current ) );
				foreach ( $keys as $key ) {
					self::require_true( $before[ $key ] === $opened[ $key ] && $before[ $key ] === $current[ $key ] );
				}
				self::require_true( ! is_link( $path ) );
				$raw      = '';
				$length   = 0;
				$deadline = microtime( true ) + 2;
				while ( ! feof( $stream ) && $length <= $before['size'] ) {
					self::require_true( microtime( true ) < $deadline );
					$chunk = fread( $stream, min( 65536, $before['size'] - $length + 1 ) );
					self::require_true( is_string( $chunk ) );
					$raw    .= $chunk;
					$length += strlen( $chunk );
				}
				$finished = fstat( $stream );
				clearstatcache( true, $path );
				// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- A removed path fails the mandatory post-read custody check.
				$after = @lstat( $path );
				self::require_true( is_array( $finished ) && is_array( $after ) );
				foreach ( $keys as $key ) {
					self::require_true( $before[ $key ] === $finished[ $key ] && $before[ $key ] === $after[ $key ] );
				}
				self::require_true( ! is_link( $path ) && strlen( $raw ) === $before['size'] && hash_equals( $sha256, hash( 'sha256', $raw ) ) );
			} finally {
				fclose( $stream );
			}
			$value = json_decode( $raw, true, 32 );
			self::require_true( is_array( $value ) );
			return $value;
		}

		/** Require the already-qualified native implementations, never caller code. */
		private static function sources() {
			$pins = array(
				array( 'MRN_MainWP_Native_DB_Recovery', 'configuration', 'dd75b00ef2c44306ac26043536e6fceb5888c0cd7f2c1225da158cf09d118c40' ),
				array( 'MRN_MainWP_Operations_API', 'get_website', '88a533875478feef3601988ef03c033fb92e9c123cbccc3ae855ca3cb870ba75' ),
				array( 'MainWP\\Dashboard\\MainWP_Manage_Backups_Handler', 'get_backup_task_run_status', '5250d1c0ca8f047cf25dc02175def5edf7fb1e30d9791fdfe8c8e9f0be9bae5b' ),
				array( 'MainWP\\Dashboard\\MainWP_DB_Backup', 'get_backup_task_by_id', '6cdcb702bb64de01b505bf5a2fdb323b4b07c8d790c212da9d01895de837db51' ),
			);
			foreach ( $pins as $pin ) {
				$method = new ReflectionMethod( $pin[0], $pin[1] );
				$file   = $method->getFileName();
				self::require_true( is_string( $file ) && is_file( $file ) && ! is_link( $file ) && filesize( $file ) <= self::LIMIT && hash_file( 'sha256', $file ) === $pin[2] );
			}
		}

		/**
		 * Canonical database integer identity; no coercion of malformed fields.
		 *
		 * @param int|string $value Database integer.
		 */
		private static function integer( $value ) {
			self::require_true( ( is_int( $value ) || ( is_string( $value ) && preg_match( '/^(?:0|[1-9][0-9]{0,15})$/D', $value ) ) ) && (int) $value >= 0 && (int) $value <= 9007199254740991 );
			return (int) $value;
		}

		/**
		 * Match existing host enrollment, authenticated native intent and exact run.
		 *
		 * @param array  $input Existing caller binding.
		 * @param array  $snapshot Private captured preimage.
		 * @param array  $config Host enrollment.
		 * @param array  $job Existing HMAC-verified native intent.
		 * @param object $task Current native task.
		 * @param int    $now Current time.
		 * @param int    $ttl Existing provider lifetime.
		 */
		private static function state( $input, $snapshot, $config, $job, $task, $now, $ttl ) {
			$binding = self::input( $input );
			self::require_true( is_int( $now ) && is_int( $ttl ) && $ttl > 0 && $ttl <= 7200 );
			$native = is_array( $snapshot ) && array_key_exists( 'native_backup_schema', $snapshot );
			if ( $native ) {
				$value = $snapshot['native_backup_schema'];
				self::require_true( is_array( $value ) && count( $value ) === 13 && ! array_diff( array_keys( $value ), array( 'schema', 'source_sha256', 'table', 'version', 'initial_state', 'rows', 'column_count', 'index_count', 'engine', 'columns_verified', 'indexes_verified', 'version_nonautoload', 'schema_sha256' ) ) && ( $value['schema'] ?? null ) === 1 && ( $value['source_sha256'] ?? null ) === '99387fd7710c670dae9472529da732933ea1db24ee871952df1122a266f6b8a3' && ( $value['table'] ?? null ) === 'wp_mainwp_child_backup_task' && ( $value['version'] ?? null ) === '1.2.0' && in_array( $value['initial_state'] ?? null, array( 'absent', 'empty' ), true ) && ( $value['rows'] ?? null ) === 0 && ( $value['column_count'] ?? null ) === 14 && ( $value['index_count'] ?? null ) === 4 && ( $value['engine'] ?? null ) === 'InnoDB' && ( $value['columns_verified'] ?? null ) === true && ( $value['indexes_verified'] ?? null ) === true && ( $value['version_nonautoload'] ?? null ) === true && is_string( $value['schema_sha256'] ?? null ) && preg_match( '/^[a-f0-9]{64}$/D', $value['schema_sha256'] ) );
				self::require_true( ( $snapshot['prefix'] ?? null ) === 'wp_' );
			}
			$fields = array( 'schema', 'binding', 'captured_at', 'prefix', 'table_names', 'data', 'summary' );
			if ( $native ) {
				$fields[] = 'native_backup_schema';
			}
			self::require_true( is_array( $snapshot ) && count( $snapshot ) === count( $fields ) && ! array_diff( array_keys( $snapshot ), $fields ) && 1 === $snapshot['schema'] && self::binding_json( $binding ) === self::binding_json( $snapshot['binding'] ) && is_int( $snapshot['captured_at'] ) && $snapshot['captured_at'] > 0 && $snapshot['captured_at'] <= $now && $now - $snapshot['captured_at'] < $ttl && is_string( $snapshot['prefix'] ) && preg_match( '/^[A-Za-z0-9_]{1,40}$/D', $snapshot['prefix'] ) && is_array( $snapshot['table_names'] ) && count( $snapshot['table_names'] ) === ( $native ? 20 : 19 ) && is_array( $snapshot['data'] ) && is_array( $snapshot['summary'] ) );
			$suffixes = array( 'commentmeta', 'comments', 'links', 'mainwp_child_changes_logs', 'mainwp_child_changes_meta', 'options', 'postmeta', 'posts', 'seopress_ai_conversations', 'seopress_content_analysis', 'seopress_seo_issues', 'seopress_significant_keywords', 'seopress_site_audit_history', 'term_relationships', 'term_taxonomy', 'termmeta', 'terms', 'usermeta', 'users' );
			if ( $native ) {
				$suffixes[] = 'mainwp_child_backup_task';
			}
			$expected_tables = array_map( static function ( $suffix ) use ( $snapshot ) { return $snapshot['prefix'] . $suffix; }, $suffixes );
			sort( $expected_tables, SORT_STRING );
			self::require_true( $snapshot['table_names'] === $expected_tables );
			self::require_true( is_array( $config ) && is_int( $config['task_id'] ?? null ) && $config['task_id'] > 0 && in_array( $config['url'] ?? null, array( self::CHILD, self::CHILD . '/' ), true ) && is_string( $config['fingerprint'] ?? null ) && preg_match( '/^[a-f0-9]{64}$/D', $config['fingerprint'] ) );
			self::require_true( is_array( $job ) && ( $job['site_id'] ?? null ) === $input['site_id'] && ( $job['url'] ?? null ) === $config['url'] && ( $job['task_id'] ?? null ) === $config['task_id'] && ( $job['fingerprint'] ?? null ) === $config['fingerprint'] && is_int( $job['requested_at'] ?? null ) && $job['requested_at'] >= $snapshot['captured_at'] && $job['requested_at'] <= $now && $now - $job['requested_at'] < $ttl && is_int( $job['baseline_run'] ?? null ) && $job['baseline_run'] >= 0 && is_int( $job['started_at'] ?? null ) && $job['started_at'] > $job['baseline_run'] && $job['started_at'] >= $job['requested_at'] && $job['started_at'] <= $now );
			self::require_true( is_object( $task ) && self::integer( $task->id ?? null ) === $config['task_id'] && 'db' === ( $task->type ?? null ) && 'manual' === ( $task->schedule ?? null ) && empty( $task->groups ) && empty( $task->template ) && empty( $task->paused ) && empty( $task->run_cancel ) && empty( $task->backup_errors ) && self::integer( $task->last_run ?? null ) === $job['started_at'] );
			return array(
				'task_id'    => $config['task_id'],
				'started_at' => $job['started_at'],
			);
		}

		/**
		 * Drive only the existing enrolled task; the provider still owns all receipts.
		 *
		 * @param array $input Existing captured binding and native nonce.
		 */
		public static function progress( $input ) {
			self::require_true( self::owned() && defined( 'WP_CLI' ) && true === WP_CLI );
			self::blocker_is_final();
			self::input( $input );
			$snapshot = self::private_snapshot( '/fixture-private', 'seopress-preimage-' . $input['operation_id'] . '.json', $input['snapshot_sha256'] );
			self::sources();
			$website = MRN_MainWP_Operations_API::get_website( $input['site_id'] );
			self::require_true( ! is_wp_error( $website ) && is_object( $website ) && (int) $website->id === $input['site_id'] && rtrim( $website->url, '/' ) === self::CHILD );
			$config = MRN_MainWP_Native_DB_Recovery::configuration( $input['site_id'], $website->url );
			self::require_true( ! is_wp_error( $config ) );
			$method = new ReflectionMethod( 'MRN_MainWP_Native_DB_Recovery', 'job' );
			if ( PHP_VERSION_ID < 80100 ) {
				$method->setAccessible( true );
			}
			$job = $method->invoke( null, $input['site_id'], $input['nonce'] );
			self::require_true( ! is_wp_error( $job ) );
			$task  = \MainWP\Dashboard\MainWP_DB_Backup::instance()->get_backup_task_by_id( $config['task_id'] );
			$state = self::state( $input, $snapshot, $config, $job, $task, time(), MRN_MainWP_Operations_API::RECEIPT_TTL );
			$reply = \MainWP\Dashboard\MainWP_Manage_Backups_Handler::get_backup_task_run_status( $state['task_id'], $state['started_at'], 0, false, null, microtime( true ) + 10 );
			self::require_true( is_array( $reply ) && ! array_key_exists( 'error', $reply ) );
			$json = wp_json_encode( $reply );
			self::require_true( is_string( $json ) && strlen( $json ) <= 65536 );
			$after = \MainWP\Dashboard\MainWP_DB_Backup::instance()->get_backup_task_by_id( $state['task_id'] );
			self::state( $input, $snapshot, $config, $job, $after, time(), MRN_MainWP_Operations_API::RECEIPT_TTL );
			return array(
				'scope'                    => 'owned-fixture-task-progress-only',
				'task_id'                  => $state['task_id'],
				'started_at'               => $state['started_at'],
				'operation_sha256'         => hash( 'sha256', $input['operation_id'] ),
				'nonce_sha256'             => hash( 'sha256', $input['nonce'] ),
				'actor_binding_sha256'     => hash( 'sha256', self::binding_json( array_intersect_key( $input, array_flip( array( 'oauth_subject_sha256', 'google_subject_sha256' ) ) ) ) ),
				'driver_response_sha256'   => hash( 'sha256', $json ),
				'backup_receipt_issued'    => false,
				'protected_edit_qualified' => false,
			);
		}
	}
} else {
	throw new RuntimeException( 'SEOPRESS_NATIVE_TASK_PROGRESS_ALREADY_DEFINED' );
}
