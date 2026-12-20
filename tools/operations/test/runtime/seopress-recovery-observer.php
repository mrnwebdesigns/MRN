<?php
/**
 * Private disposable SEOPress row-restoration witness; never a public ability.
 *
 * Capture runs only through the existing signed Child transport. Restore runs
 * only in the owned Dashboard fixture CLI, reusing the actual native archive,
 * catalog validation and Sandbox. No product source or receipt is changed.
 *
 * @package MRN_Enhanced_MCP_Fixtures
 */

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.PreparedSQL.NotPrepared -- Fixed fixture-only read queries use validated numeric IDs and fixed prefixed table names; archive SQL is executed only by the existing MainWP Sandbox.

return static function ( $request ) {
	$stage            = 'input';
	$sandbox          = null;
	$connection       = null;
	$store            = null;
	$reservation      = 0;
	$cleanup          = true;
	$read_transaction = false;
	$result           = array(
		'result' => 'FAIL',
		'stage'  => $stage,
	);
	$json             = static function ( $value ) use ( &$json ) {
		if ( is_array( $value ) ) {
			if ( $value && array_keys( $value ) !== range( 0, count( $value ) - 1 ) ) {
				ksort( $value, SORT_STRING ); }
			foreach ( $value as $key => $item ) {
				$value[ $key ] = json_decode( $json( $item ), true ); }
		}
		return wp_json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS );
	};
	$hash             = static function ( $value ) use ( $json ) {
		return hash( 'sha256', $json( $value ) );
	};
	$fail             = static function () {
		throw new RuntimeException( 'Private fixture witness refused.' );
	};
	$reflect          = static function ( $class_name, $method, $arguments ) {
		$call = new ReflectionMethod( $class_name, $method );
		if ( PHP_VERSION_ID < 80100 ) {
			$call->setAccessible( true ); }
		return $call->invokeArgs( null, $arguments );
	};
	$native_schema_valid = static function ( $value ) {
		return is_array( $value ) && count( $value ) === 13 && ! array_diff( array_keys( $value ), array( 'schema', 'source_sha256', 'table', 'version', 'initial_state', 'rows', 'column_count', 'index_count', 'engine', 'columns_verified', 'indexes_verified', 'version_nonautoload', 'schema_sha256' ) ) && ( $value['schema'] ?? null ) === 1 && ( $value['source_sha256'] ?? null ) === '99387fd7710c670dae9472529da732933ea1db24ee871952df1122a266f6b8a3' && ( $value['table'] ?? null ) === 'wp_mainwp_child_backup_task' && ( $value['version'] ?? null ) === '1.2.0' && in_array( $value['initial_state'] ?? null, array( 'absent', 'empty' ), true ) && ( $value['rows'] ?? null ) === 0 && ( $value['column_count'] ?? null ) === 14 && ( $value['index_count'] ?? null ) === 4 && ( $value['engine'] ?? null ) === 'InnoDB' && ( $value['columns_verified'] ?? null ) === true && ( $value['indexes_verified'] ?? null ) === true && ( $value['version_nonautoload'] ?? null ) === true && is_string( $value['schema_sha256'] ?? null ) && preg_match( '/^[a-f0-9]{64}$/D', $value['schema_sha256'] );
	};
	$base_fields      = array( 'site_id', 'site_url', 'operation_id', 'digest', 'target_id', 'sentinel_id', 'oauth_subject_sha256', 'google_subject_sha256' );
	$hash_fields      = array( 'digest', 'oauth_subject_sha256', 'google_subject_sha256' );
	try {
		if ( ! is_array( $request ) ) {
			$fail(); }
		$mode   = $request['mode'] ?? null;
		$native_schema = array_key_exists( 'native_backup_schema', $request ) ? $request['native_backup_schema'] : null;
		if ( array_key_exists( 'native_backup_schema', $request ) && ! $native_schema_valid( $native_schema ) ) {
			$fail(); }
		$fields = array_merge( array( 'mode' ), $base_fields, 'restore' === $mode ? array( 'nonce', 'snapshot_path', 'snapshot_sha256' ) : array(), null !== $native_schema ? array( 'native_backup_schema' ) : array() );
		if ( ! is_array( $request ) || ! in_array( $mode, array( 'capture', 'restore' ), true ) || count( $request ) !== count( $fields ) || array_diff( array_keys( $request ), $fields ) ) {
			$fail(); }
		foreach ( array( 'site_id', 'target_id', 'sentinel_id' ) as $field ) {
			if ( ! is_int( $request[ $field ] ) || $request[ $field ] < 1 || $request[ $field ] > 9007199254740991 ) {
				$fail(); }
		}
		foreach ( $hash_fields as $field ) {
			if ( ! is_string( $request[ $field ] ) || ! preg_match( '/^[a-f0-9]{64}$/D', $request[ $field ] ) ) {
				$fail(); }
		}
		if ( $request['target_id'] === $request['sentinel_id'] || 'https://child.fixture.example.invalid' !== $request['site_url'] || ! is_string( $request['operation_id'] ) || ! preg_match( '/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D', $request['operation_id'] ) ) {
			$fail(); }
		$binding = array_intersect_key( $request, array_flip( $base_fields ) );
		$stage   = 'environment';
		if ( '1' !== getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) || 'local' !== wp_get_environment_type() ) {
			$fail(); }
		if ( 'capture' === $mode ) {
			// Exact observed signed native request; no frontend/CLI replacement.
			// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized, WordPress.Security.ValidatedSanitizedInput.MissingUnslash -- Exact method/path checks only; no input is forwarded.
			$native_path = isset( $_SERVER['REQUEST_URI'] ) && is_string( $_SERVER['REQUEST_URI'] ) ? wp_parse_url( wp_unslash( $_SERVER['REQUEST_URI'] ), PHP_URL_PATH ) : null;
			// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized, WordPress.Security.ValidatedSanitizedInput.MissingUnslash -- Exact raw POST equality rejects other methods.
			if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? null ) || '/wp-admin/admin-ajax.php' !== $native_path || 1 !== did_action( 'plugins_loaded' ) || home_url() !== $request['site_url'] || defined( 'WP_CLI' ) || defined( 'REST_REQUEST' ) || ! defined( 'WP_ADMIN' ) || true !== WP_ADMIN || ! defined( 'DOING_AJAX' ) || true !== DOING_AJAX || ! is_admin() || ! wp_doing_ajax() || 1 !== did_action( 'init' ) || 0 !== did_action( 'admin_init' ) ) {
				$fail(); }
		} elseif ( ! defined( 'WP_CLI' ) || true !== WP_CLI || 'https://wpcontrol.mrndev.io' !== home_url() ) {
			$fail();
		}
		$suffixes  = array( 'commentmeta', 'comments', 'links', 'mainwp_child_changes_logs', 'mainwp_child_changes_meta', 'options', 'postmeta', 'posts', 'seopress_ai_conversations', 'seopress_content_analysis', 'seopress_seo_issues', 'seopress_significant_keywords', 'seopress_site_audit_history', 'term_relationships', 'term_taxonomy', 'termmeta', 'terms', 'usermeta', 'users' );
		if ( null !== $native_schema ) {
			$suffixes[] = 'mainwp_child_backup_task';
		}
		$read      = static function ( $select, $prefix ) use ( $request, $suffixes, $json, $fail ) {
			if ( ! is_string( $prefix ) || ! preg_match( '/^[A-Za-z0-9_]{1,40}$/D', $prefix ) ) {
				$fail(); }
			$tables = array();
			foreach ( $select( 'SHOW TABLES' ) as $row ) {
				$tables[] = array_values( $row )[0]; }
			sort( $tables, SORT_STRING );
			$expected = array_map(
				static function ( $suffix ) use ( $prefix ) {
					return $prefix . $suffix;
				},
				$suffixes
			);
			sort( $expected, SORT_STRING );
			if ( $tables !== $expected || count( $suffixes ) !== count( $tables ) ) {
				$fail(); }
			$q        = static function ( $suffix ) use ( $prefix ) {
				return chr( 96 ) . $prefix . $suffix . chr( 96 );
			};
			$keywords = $select( 'SELECT id,post_id,word,count,tf+0e0 AS tf FROM ' . $q( 'seopress_significant_keywords' ) . ' ORDER BY id LIMIT 50001' );
			if ( count( $keywords ) > 50000 ) {
				$fail(); }
			$data = array( 'keyword_rows' => $keywords );
			foreach ( array(
				'target'   => $request['target_id'],
				'sentinel' => $request['sentinel_id'],
			) as $kind => $id ) {
				$posts = $select( 'SELECT * FROM ' . $q( 'posts' ) . ' WHERE ID=' . $id . ' LIMIT 2' );
				if ( 1 !== count( $posts ) || (string) $id !== (string) $posts[0]['ID'] || ! in_array( $posts[0]['post_type'] ?? null, array( 'post', 'page' ), true ) || 'publish' !== ( $posts[0]['post_status'] ?? null ) || '' !== ( $posts[0]['post_password'] ?? null ) ) {
					$fail(); }
				$meta = $select( 'SELECT meta_id,post_id,meta_key,meta_value FROM ' . $q( 'postmeta' ) . ' WHERE post_id=' . $id . ' ORDER BY meta_id LIMIT 2049' );
				if ( count( $meta ) > 2048 || ( 'sentinel' === $kind && ! $meta ) ) {
					$fail(); }
				$data[ $kind . '_post' ] = $posts;
				$data[ $kind . '_meta' ] = $meta;
			}
			// Encode raw SQL strings, including arbitrary metadata bytes, losslessly.
			foreach ( $data as &$rows ) {
				foreach ( $rows as &$row ) {
					foreach ( $row as $field => &$value ) {
						if ( ! preg_match( '/^[A-Za-z0-9_]{1,64}$/D', $field ) || ( null !== $value && ! is_scalar( $value ) ) ) {
							$fail(); }
						// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- Lossless SQL-byte encoding in a private fixture preimage, never executable code.
						$value = null === $value ? null : base64_encode( (string) $value );
					}
					unset( $value );
					ksort( $row, SORT_STRING );
				}
				unset( $row );
			}
			unset( $rows );
			if ( strlen( $json( $data ) ) > 8388608 ) {
				$fail(); }
			return array(
				'table_names' => $tables,
				'data'        => $data,
			);
		};
		$summarize = static function ( $data ) use ( $request, $hash, $json, $fail ) {
			$counts = array();
			$hashes = array();
			$groups = array( 'keyword_rows', 'target_post', 'target_meta', 'sentinel_post', 'sentinel_meta' );
			if ( ! is_array( $data ) || count( $data ) !== count( $groups ) || array_diff( array_keys( $data ), $groups ) || strlen( $json( $data ) ) > 8388608 ) {
				$fail(); }
			foreach ( $groups as $group ) {
				if ( ! is_array( $data[ $group ] ?? null ) ) {
					$fail(); }
				if ( count( $data[ $group ] ) > ( 'keyword_rows' === $group ? 50000 : ( false !== strpos( $group, '_meta' ) ? 2048 : 1 ) ) || ( in_array( $group, array( 'target_post', 'sentinel_post', 'sentinel_meta' ), true ) && ! $data[ $group ] ) ) {
					$fail(); }
				foreach ( $data[ $group ] as $row ) {
					if ( ! is_array( $row ) || ! $row ) {
						$fail(); }
					foreach ( $row as $field => $value ) {
						// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode, WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode -- Canonical validation of the private lossless SQL-byte representation.
						if ( ! is_string( $field ) || ! preg_match( '/^[A-Za-z0-9_]{1,64}$/D', $field ) || ( null !== $value && ( ! is_string( $value ) || base64_encode( base64_decode( $value, true ) ) !== $value ) ) ) {
							$fail(); }
					}
				}
				$counts[ $group ] = count( $data[ $group ] );
				$hashes[ $group ] = $hash( $data[ $group ] );
			}
			$counts['target_keywords']   = 0;
			$counts['sentinel_keywords'] = 0;
			foreach ( $data['keyword_rows'] as $row ) {
				// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode -- Read only the encoded synthetic numeric post identity; never evaluate bytes.
				$id = base64_decode( $row['post_id'], true );
				if ( (string) $request['target_id'] === $id ) {
					++$counts['target_keywords']; }
				if ( (string) $request['sentinel_id'] === $id ) {
					++$counts['sentinel_keywords']; }
			}
			$counts['unrelated_keywords'] = $counts['keyword_rows'] - $counts['target_keywords'];
			if ( $counts['sentinel_keywords'] < 1 || $counts['unrelated_keywords'] < 1 ) {
				$fail(); }
			$columns = array();
			foreach ( array( 'id', 'post_id', 'word', 'count', 'tf' ) as $field ) {
				$columns[ $field ] = $hash( array_column( $data['keyword_rows'], $field ) ); }
			return array(
				'counts'                => $counts,
				'hashes'                => $hashes,
				'keyword_column_hashes' => $columns,
			);
		};
		if ( 'capture' === $mode ) {
			$stage = 'capture';
			global $wpdb;
			$select = static function ( $sql ) use ( $wpdb, $fail ) {
				$rows = $wpdb->get_results( $sql, ARRAY_A );
				if ( ! is_array( $rows ) || $wpdb->last_error ) {
					$fail(); }
				return $rows;
			};
			if ( '0' !== (string) $wpdb->get_var( 'SELECT @@session.in_transaction' ) || false === $wpdb->query( 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ' ) || false === $wpdb->query( 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY' ) ) {
				$fail(); }
			$read_transaction = true;
			$captured         = $read( $select, $wpdb->prefix );
			$summary          = $summarize( $captured['data'] );
			$result           = array(
				'schema'      => 1,
				'binding'     => $binding,
				'captured_at' => time(),
				'prefix'      => $wpdb->prefix,
				'table_names' => $captured['table_names'],
				'data'        => $captured['data'],
				'summary'     => $summary,
			);
			if ( null !== $native_schema ) {
				if ( 'wp_' !== $wpdb->prefix ) {
					$fail(); }
				$result['native_backup_schema'] = $native_schema;
			}
			if ( strlen( $json( $result ) ) > 8388608 ) {
				$fail(); }
		} else {
			$stage = 'snapshot';
			$id    = $request['operation_id'];
			$path  = '/fixture-private/seopress-preimage-' . $id . '.json';
			if ( ! is_string( $request['nonce'] ) || ! preg_match( '/^[a-f0-9]{12}$/D', $request['nonce'] ) || $request['snapshot_path'] !== $path || ! is_string( $request['snapshot_sha256'] ) || ! preg_match( '/^[a-f0-9]{64}$/D', $request['snapshot_sha256'] ) ) {
				$fail(); }
			clearstatcache( true, $path );
			if ( ! is_file( $path ) || ! is_readable( $path ) || ! is_dir( '/fixture-private' ) ) {
				$fail(); }
			$stat   = lstat( $path );
			$parent = lstat( '/fixture-private' );
			if ( ! is_array( $stat ) || ! is_array( $parent ) || ! is_file( $path ) || is_link( $path ) || 1 !== $stat['nlink'] || 0600 !== ( $stat['mode'] & 0777 ) || ! is_dir( '/fixture-private' ) || is_link( '/fixture-private' ) || 0700 !== ( $parent['mode'] & 0777 ) || $stat['size'] < 1 || $stat['size'] > 8388608 ) {
				$fail(); }
			// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Fixed local private fixture file, never a URL or caller-selected path.
			$raw = file_get_contents( $path );
			if ( ! is_string( $raw ) || ! hash_equals( $request['snapshot_sha256'], hash( 'sha256', $raw ) ) ) {
				$fail(); }
			$before = json_decode( $raw, true, 32 );
			if ( ! is_array( $before ) || count( $before ) !== ( null !== $native_schema ? 8 : 7 ) || array_diff( array_keys( $before ), array_merge( array( 'schema', 'binding', 'captured_at', 'prefix', 'table_names', 'data', 'summary' ), null !== $native_schema ? array( 'native_backup_schema' ) : array() ) ) || ( null !== $native_schema && ( 'wp_' !== ( $before['prefix'] ?? null ) || $json( $before['native_backup_schema'] ?? null ) !== $json( $native_schema ) ) ) || 1 !== $before['schema'] || $json( $binding ) !== $json( $before['binding'] ) || ! is_int( $before['captured_at'] ) || $before['captured_at'] > time() || $json( $summarize( $before['data'] ) ) !== $json( $before['summary'] ) ) {
				$fail(); }
			$stage  = 'claim';
			$record = $reflect( 'MRN_MainWP_Content', 'record', array( $id ) );
			$claim  = get_option( 'mrn_write_recovery_used_' . hash( 'sha256', $request['site_id'] . ':' . $request['nonce'] ) );
			$audit  = get_option( 'mrn_content_audit_' . $id );
			if ( is_wp_error( $record ) || ! is_array( $claim ) || ! is_array( $audit ) || ( $claim['operation_id'] ?? null ) !== $id || ( $audit['state'] ?? null ) !== 'completed' || ( $record['review']['operation_id'] ?? null ) !== $id || ( $record['review']['digest'] ?? null ) !== $request['digest'] || ( $record['review']['site_id'] ?? null ) !== $request['site_id'] || ( $record['review']['site_url'] ?? null ) !== $request['site_url'] || ( $record['review']['target']['post_id'] ?? null ) !== $request['target_id'] || ! hash_equals( $request['oauth_subject_sha256'], hash( 'sha256', $record['actor']['oauth_subject'] ?? '' ) ) || ! hash_equals( $request['google_subject_sha256'], hash( 'sha256', $record['actor']['sub'] ?? '' ) ) ) {
				$fail(); }
			if ( ! is_string( $record['actor']['oauth_subject'] ?? null ) || '' === $record['actor']['oauth_subject'] || ! is_string( $record['actor']['sub'] ?? null ) || '' === $record['actor']['sub'] || ( $record['review']['target']['kind'] ?? null ) !== 'post' || ! in_array( $record['review']['target']['field'] ?? null, array( 'post_title', 'post_content', 'post_excerpt' ), true ) || true !== ( $audit['changed'] ?? null ) ) {
				$fail(); }
			$evidence = $claim['recovery'] ?? null;
			if ( ! is_array( $evidence ) || count( $evidence ) !== 4 || array_diff( array_keys( $evidence ), array( 'provider', 'evidence_sha256', 'object_reference', 'restore_reference' ) ) || ( $evidence['provider'] ?? null ) !== 'mainwp-native' ) {
				$fail(); }
			foreach ( array( 'evidence_sha256', 'object_reference', 'restore_reference' ) as $field ) {
				if ( ! is_string( $evidence[ $field ] ?? null ) || ! preg_match( '/^[a-f0-9]{64}$/D', $evidence[ $field ] ) ) {
					$fail(); }
			}
			$stage = 'catalog';
			$job   = $reflect( 'MRN_MainWP_Native_DB_Recovery', 'job', array( $request['site_id'], $request['nonce'] ) );
			if ( is_wp_error( $job ) || ! is_int( $job['snapshot_id'] ?? null ) || $job['snapshot_id'] < 1 || ( $job['requested_at'] ?? 0 ) < $before['captured_at'] || ! ( $job['issued'] ?? false ) || ( $job['artifact']['reference_sha256'] ?? null ) !== $evidence['object_reference'] ) {
				$fail(); }
			$snapshot = \MainWP\Dashboard\MainWP_Backup_Snapshots::instance()->get_snapshot_by_id( $job['snapshot_id'] );
			if ( ! is_object( $snapshot ) || ! isset( $snapshot->created ) ) {
				$fail(); }
			$stored = array(
				'native_nonce'       => $request['nonce'],
				'native_snapshot_id' => $job['snapshot_id'],
				'started_at'         => $job['started_at'],
				'completed_at'       => (int) $snapshot->created,
				'native_artifact'    => $job['artifact'],
			);
			// Validate retained native metadata only; no bearer receipt/proof is reissued.
			if ( true !== MRN_MainWP_Native_DB_Recovery::validate( $request['site_id'], $stored ) ) {
				$fail(); }
			$resolved = \MainWP\Dashboard\MainWP_Backup_Snapshot_Catalog::instance()->resolve_restorable_chain( $job['snapshot_id'], $request['site_id'] );
			$archive  = $resolved['plan'][0]['local_path'] ?? '';
			$artifact = $reflect( 'MRN_MainWP_Native_DB_Recovery', 'retained_artifact', array( $request['site_id'], $job['snapshot_id'] ) );
			if ( is_wp_error( $artifact ) || $artifact !== $job['artifact'] || ! is_string( $archive ) || hash_file( 'sha256', $archive ) !== $artifact['sha256'] ) {
				$fail(); }
			$info = $reflect( 'MRN_MainWP_Native_DB_Recovery', 'archive_info', array( $archive, $request['site_url'] ) );
			if ( is_wp_error( $info ) || ( $info['table_names'] ?? null ) !== $before['table_names'] || ( $info['table_prefix'] ?? null ) !== $before['prefix'] || count( $suffixes ) !== ( $info['table_count'] ?? null ) ) {
				$fail(); }
			$stage       = 'restore';
			$store       = \MainWP\Dashboard\MainWP_Backup_Restore_Job_Store::instance();
			$reservation = $store->reserve_site( $request['site_id'], 'test_restore', $job['snapshot_id'] );
			if ( $reservation < 1 ) {
				$fail(); }
			$sandbox = new \MainWP\Dashboard\MainWP_Backup_TestRestore_Sandbox();
			if ( $sandbox->decompressed_sql_dump_bytes( $archive, MRN_MainWP_Native_DB_Recovery::LIMIT ) > MRN_MainWP_Native_DB_Recovery::LIMIT || ! $store->renew_reservation( $reservation ) ) {
				$fail(); }
			$sandbox->bring_up();
			$sandbox->import_database( $archive );
			global $wpdb;
			$host = $wpdb->parse_db_host( DB_HOST );
			// phpcs:ignore WordPress.DB.RestrictedClasses.mysql__mysqli -- Independent readback of the existing Sandbox database only, never the live WordPress handle.
			$connection = new mysqli( $host[0], DB_USER, DB_PASSWORD, $sandbox->db_name(), $host[1] ?? 0, $host[2] ?? null );
			$connection->set_charset( 'utf8mb4' );
			$select   = static function ( $sql ) use ( $connection, $fail ) {
				$rows = $connection->query( $sql );
				if ( ! $rows instanceof mysqli_result ) {
					$fail(); }
				return $rows->fetch_all( MYSQLI_ASSOC );
			};
			$actual   = $read( $select, $before['prefix'] );
			$observed = $summarize( $actual['data'] );
			if ( ! $store->renew_reservation( $reservation ) || hash_file( 'sha256', $archive ) !== $artifact['sha256'] ) {
				$fail(); }
			$stage      = 'compare';
			$mismatches = array();
			foreach ( array_keys( $before['summary']['hashes'] ) as $group ) {
				if ( $before['summary']['hashes'][ $group ] !== $observed['hashes'][ $group ] ) {
					$mismatches[] = $group; }
			}
			$result = array(
				'result'                => $mismatches ? 'FAIL' : 'PASS',
				'stage'                 => $mismatches ? 'compare' : 'verified',
				'operation_id'          => $id,
				'digest'                => $request['digest'],
				'site_id'               => $request['site_id'],
				'nonce'                 => $request['nonce'],
				'archive_sha256'        => $artifact['sha256'],
				'claim_evidence_sha256' => $evidence['evidence_sha256'],
				'snapshot_sha256'       => $request['snapshot_sha256'],
				'restored_tables'       => count( $actual['table_names'] ),
				'expected'              => $before['summary'],
				'observed'              => $observed,
				'mismatches'            => $mismatches,
			);
		}
	} catch ( Throwable $error ) {
		$result = array(
			'result' => 'FAIL',
			'stage'  => $stage,
		);
	} finally {
		if ( $read_transaction ) {
			global $wpdb;
			if ( false === $wpdb->query( 'ROLLBACK' ) ) {
				$cleanup = false; }
		}
		if ( $connection instanceof mysqli ) {
			try {
				$connection->close();
			} catch ( Throwable $error ) {
				$cleanup = false; }
		}
		if ( $sandbox ) {
			try {
				$sandbox->tear_down();
			} catch ( Throwable $error ) {
				$cleanup = false; }
			$check = null;
			try {
				global $wpdb;
				$host = $wpdb->parse_db_host( DB_HOST );
				// phpcs:ignore WordPress.DB.RestrictedClasses.mysql__mysqli -- Independent confirmation that the existing Sandbox removed its own scratch database.
				$check     = new mysqli( $host[0], DB_USER, DB_PASSWORD, '', $host[1] ?? 0, $host[2] ?? null );
				$statement = $check->prepare( 'SELECT COUNT(*) AS remaining FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?' );
				$name      = $sandbox->db_name();
				$statement->bind_param( 's', $name );
				$statement->execute();
				$row       = $statement->get_result()->fetch_assoc();
				$temporary = $sandbox->temp_dir();
				$cleanup   = $cleanup && (string) ( $row['remaining'] ?? '1' ) === '0' && ! is_wp_error( $temporary ) && ! is_dir( $temporary ) && ! is_dir( untrailingslashit( $temporary ) . '-phar/' );
			} catch ( Throwable $error ) {
				$cleanup = false; } finally {
				if ( $check instanceof mysqli ) {
					try {
						$check->close();
					} catch ( Throwable $error ) {
						$cleanup = false; }
				}
				}
		}
		if ( $store && $reservation > 0 ) {
			try {
				$store->release_reservation( $reservation );
				global $wpdb;
				$cleanup = $cleanup && null === $store->get_job( $reservation ) && '' === $wpdb->last_error;
			} catch ( Throwable $error ) {
				$cleanup = false; }
		}
	}
	if ( ! $cleanup ) {
		return array(
			'result' => 'FAIL',
			'stage'  => 'cleanup',
		); }
	if ( 'restore' === ( $request['mode'] ?? null ) ) {
		$result['cleanup_verified'] = true; }
	return $result;
};
