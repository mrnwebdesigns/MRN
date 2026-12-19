<?php
/**
 * Current SEOPress core-subset diagnostic in an owned disposable WordPress.
 * No real identities, hosted approvals, backup receipts or MainWP proof.
 */
if ( PHP_SAPI !== 'cli' || getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) !== '1' || ! in_array( $argv[1] ?? '', array( 'initialize', 'observe' ), true ) ) {
	fwrite( STDERR, "SEOPRESS_FIXTURE_ENVIRONMENT_REQUIRED\n" );
	exit( 1 );
}
$mode = $argv[1];
// Explicit fixture inputs; this is a direct adapter probe, not a signed HTTP claim.
$fixture_post_inputs = array();
$_POST = $fixture_post_inputs;
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['HTTP_HOST']      = 'child.fixture.example.invalid';
$_SERVER['SERVER_NAME']    = 'child.fixture.example.invalid';
$_SERVER['REQUEST_URI']    = '/';
$_SERVER['HTTPS']          = 'on';
$_SERVER['SERVER_PORT']    = '443';
if ( 'initialize' === $mode ) {
	define( 'WP_INSTALLING', true );
}
$stage = 'configuration';
try {
	$config_hash = getenv( 'MRN_SEOPRESS_CONFIG_SHA256' );
	if ( ! is_string( $config_hash ) || ! preg_match( '/^[a-f0-9]{64}$/D', $config_hash ) || ! is_file( '/runtime/wp-config.php' ) || hash_file( 'sha256', '/runtime/wp-config.php' ) !== $config_hash || ! is_file( '/runtime/wp-content/.mrn-seopress-fixture' ) || file_get_contents( '/runtime/wp-content/.mrn-seopress-fixture' ) !== 'mrn-seopress-fixture-20261219' ) {
		throw new RuntimeException( 'Fixture configuration custody mismatch' );
	}
	$stage = 'boot';
	require '/runtime/wp-load.php';
	$stage = 'identity';
	$identity_checks = array( 'database_matches' => DB_NAME === 'mrn_seopress_20261219', 'environment_local' => wp_get_environment_type() === 'local',
		'home_matches' => 'initialize' === $mode ? ( defined( 'WP_HOME' ) && WP_HOME === 'https://child.fixture.example.invalid' && defined( 'WP_SITEURL' ) && WP_SITEURL === WP_HOME ) : untrailingslashit( home_url() ) === 'https://child.fixture.example.invalid', 'is_multisite' => is_multisite(),
		'is_admin' => is_admin(), 'wp_admin_defined' => defined( 'WP_ADMIN' ), 'wp_admin_value' => defined( 'WP_ADMIN' ) ? WP_ADMIN : null,
		'wp_cli_defined' => defined( 'WP_CLI' ), 'wp_cli_value' => defined( 'WP_CLI' ) ? WP_CLI : null );
	if ( ! $identity_checks['database_matches'] || ! $identity_checks['environment_local'] || ! $identity_checks['home_matches'] || is_multisite() || is_admin() || defined( 'WP_CLI' ) ) {
		throw new RuntimeException( 'Fixture identity mismatch' );
	}
	$plugins = array( 'wp-seopress/seopress.php', 'wp-seopress-pro/seopress-pro.php' );
	if ( 'initialize' === $mode ) {
		$stage = 'install';
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
		if ( is_blog_installed() ) {
			throw new RuntimeException( 'Fixture database already initialized' );
		}
		$result = wp_install( 'MRN SEOPress disposable fixture', 'mrn_seopress_fixture', 'fixture@example.invalid', false );
		if ( is_wp_error( $result ) ) {
			throw new RuntimeException( 'Fixture installation failed' );
		}
		wp_set_current_user( (int) $result['user_id'] );
		update_option( 'home', 'https://child.fixture.example.invalid' );
		update_option( 'siteurl', 'https://child.fixture.example.invalid' );
		update_option( 'template', 'mrn-seopress-native-fixture' );
		update_option( 'stylesheet', 'mrn-seopress-native-fixture' );
		$stage = 'activate';
		foreach ( $plugins as $plugin ) {
			$result = activate_plugin( $plugin, '', false, false );
			if ( is_wp_error( $result ) ) {
				throw new RuntimeException( 'Fixture plugin activation failed' );
			}
		}
		echo wp_json_encode( array( 'result' => 'PASS', 'scope' => 'isolated-seopress-core-subset-initialization', 'productionModified' => false ) ) . "\n";
		return;
	}
	global $wpdb;
	foreach ( array( 'home', 'siteurl' ) as $key ) {
		if ( $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $key ) ) !== 'https://child.fixture.example.invalid' ) {
			throw new RuntimeException( 'Persisted fixture identity mismatch' );
		}
	}
	$stage = 'activation-verification';
	$active = get_option( 'active_plugins' );
	sort( $active );
	sort( $plugins );
	if ( $active !== $plugins || wp_get_mu_plugins() ) {
		throw new RuntimeException( 'Fixture activation mismatch' );
	}
	$user = get_user_by( 'login', 'mrn_seopress_fixture' );
	if ( ! $user ) {
		throw new RuntimeException( 'Fixture user missing' );
	}
	wp_set_current_user( $user->ID );
	$stage = 'seed';
	$post_id = get_option( 'mrn_seopress_fixture_post_id' );
	if ( ! $post_id ) {
		$post_id = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Original SEOPress fixture title', 'post_content' => '<p>Original SEOPress fixture body explains the isolated WordPress editing scenario with meaningful published content. The fixture exercises genuine search metadata callbacks and preserves this content as the exact before state. It is synthetic material owned by MRN and contains no client information, account credentials, license keys or production values.</p>', 'post_name' => 'native-child-fixture' ), true );
		if ( is_wp_error( $post_id ) || $post_id < 1 ) {
			throw new RuntimeException( 'Fixture post initialization failed' );
		}
		foreach ( array( 'mrn_seo_title' => 'Retired MRN title unchanged é雪', 'mrn_seo_description' => 'Retired MRN description / source-only',
			'_wds_title' => 'Retired SmartCrawl title DISTINCT destination', '_wds_metadesc' => 'Retired SmartCrawl description differs from MRN source' ) as $key => $value ) {
			update_post_meta( $post_id, $key, $value );
		}
		update_option( 'mrn_seopress_fixture_post_id', $post_id );
	}
	$post_id = (int) $post_id;
	if ( ! get_option( 'mrn_seopress_fixture_sentinel_post' ) ) {
		$sentinel = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'draft', 'post_title' => 'Unrelated fixture sentinel', 'post_content' => 'Unrelated content must remain byte-identical.' ), true );
		if ( is_wp_error( $sentinel ) || $sentinel < 1 ) {
			throw new RuntimeException( 'Fixture sentinel initialization failed' );
		}
		update_post_meta( $sentinel, 'mrn_fixture_unrelated', array( 'nested' => 'Retain exact unrelated metadata é雪' ) );
		update_option( 'mrn_seopress_fixture_sentinel_post', $sentinel );
	}
	$stage = 'adapter-source';
	$files   = array(
		'content-posts.php' => '4336234f588fa7192a46429c775daa75b7b99776f70df1274419b93920cab6b3',
		'content-parity.php' => '0edd7d26728a8215d65a4f4c259e50c7c1899b914e6bc11e0d63b01106a2b4e7',
	);
	foreach ( $files as $file => $sha256 ) {
		if ( hash_file( 'sha256', '/opt/mrn-seopress-fixture/' . $file ) !== $sha256 ) {
			throw new RuntimeException( 'Immutable adapter source mismatch' );
		}
	}
	$mrn_content_measure = require '/opt/mrn-seopress-fixture/content-parity.php';
	$adapter             = require '/opt/mrn-seopress-fixture/content-posts.php';
	$target              = array( 'kind' => 'post', 'post_type' => 'page', 'post_id' => $post_id, 'field' => 'post_title' );
	$request             = array( 'mode' => 'inspect', 'site_id' => 1, 'site_url' => 'https://child.fixture.example.invalid', 'target' => $target );
	$stage               = 'inspect';
	$inspection          = $adapter( $request );
	if ( empty( $inspection['success'] ) ) {
		throw new RuntimeException( 'Original adapter inspection refused' );
	}
	// This is the exact original guard's ordered hook surface, not an allowlist.
	global $wp_filter, $wpdb, $wp_version;
	$hooks = array( 'pre_post_update', 'wp_insert_post_data', 'wp_insert_post_empty_content', 'post_updated', 'edit_post', 'save_post', 'wp_insert_post', 'wp_after_insert_post', 'transition_post_status', 'publish_to_publish', 'clean_post_cache', 'set_object_terms' );
	foreach ( array( 'post_title', 'post_content', 'post_excerpt', 'post_name' ) as $field ) {
		$hooks[] = 'pre_' . $field;
		$hooks[] = str_replace( 'post_', '', $field ) . '_save_pre';
	}
	foreach ( array( 'edit_post_', 'save_post_', 'publish_' ) as $prefix ) {
		$hooks[] = $prefix . 'page';
	}
	$stage = 'callback-observation';
	$callbacks = array();
	foreach ( $hooks as $hook ) {
		foreach ( $wp_filter[ $hook ]->callbacks ?? array() as $priority => $entries ) {
			foreach ( $entries as $entry ) {
				$callback = $entry['function'];
				$reflect  = is_array( $callback ) ? new ReflectionMethod( $callback[0], $callback[1] ) : ( is_string( $callback ) && false !== strpos( $callback, '::' ) ? new ReflectionMethod( $callback ) : new ReflectionFunction( $callback ) );
				$file     = $reflect->getFileName();
				if ( ! $file || ( strpos( $file, WP_PLUGIN_DIR . '/wp-seopress/' ) !== 0 && strpos( $file, WP_PLUGIN_DIR . '/wp-seopress-pro/' ) !== 0 ) ) {
					continue;
				}
				$callbacks[] = array( 'hook' => $hook, 'priority' => $priority, 'accepted_args' => $entry['accepted_args'],
					'class' => is_array( $callback ) ? ( is_object( $callback[0] ) ? get_class( $callback[0] ) : $callback[0] ) : null,
					'method' => is_array( $callback ) ? $callback[1] : $reflect->getName(), 'file' => substr( $file, strlen( WP_PLUGIN_DIR ) + 1 ),
					'sha256' => hash_file( 'sha256', $file ), 'required_parameters' => $reflect->getNumberOfRequiredParameters(),
					'total_parameters' => $reflect->getNumberOfParameters() );
			}
		}
	}
	$fingerprint = static function () use ( $wpdb ) {
		$tables = $wpdb->get_col( $wpdb->prepare( 'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=%s ORDER BY TABLE_NAME', DB_NAME ) );
		$out    = array();
		foreach ( $tables as $table ) {
			if ( ! preg_match( '/^mrnseo_[A-Za-z0-9_]+$/D', $table ) ) {
				throw new RuntimeException( 'Fixture table outside namespace' );
			}
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM %i', $table ), ARRAY_A );
			if ( ! is_array( $rows ) || $wpdb->last_error ) {
				throw new RuntimeException( 'Fixture table read failed' );
			}
			$serialized = array_map( static function ( $row ) { ksort( $row, SORT_STRING ); return wp_json_encode( $row ); }, $rows );
			sort( $serialized, SORT_STRING );
			$out[ $table ] = array( 'rows' => count( $rows ), 'sha256' => hash( 'sha256', wp_json_encode( $serialized ) ) );
		}
		return $out;
	};
	$stage = 'baseline';
	$before     = $fingerprint();
	$stage = 'parity-measurement';
	$measurement = $mrn_content_measure( $post_id, array() );
	$normalize = null;
	if ( ! empty( $measurement['success'] ) ) {
		$request['mode']          = 'normalize';
		$request['new_value']     = 'Reviewed current SEOPress title';
		$request['parity_sha256'] = $measurement['sha256'];
		$request['parity_options'] = array();
		$stage                   = 'normalize';
		$normalize               = $adapter( $request );
	}
	$stage = 'after-fingerprint';
	$after = $fingerprint();
	$raw_evidence = array();
	foreach ( array( 'inspection' => $inspection, 'parity' => $measurement, 'request' => $request, 'normalize' => $normalize ) as $name => $value ) {
		$bytes = wp_json_encode( $value );
		if ( ! is_string( $bytes ) || ( defined( 'DB_PASSWORD' ) && DB_PASSWORD !== '' && strpos( $bytes, DB_PASSWORD ) !== false ) ) {
			throw new RuntimeException( 'Fixture evidence credential boundary' );
		}
		$file = '/evidence/original-' . $name . '.json';
		$handle = fopen( $file, 'x' );
		if ( ! $handle || fwrite( $handle, $bytes ) !== strlen( $bytes ) ) {
			throw new RuntimeException( 'Fixture private evidence unavailable' );
		}
		fclose( $handle );
		chmod( $file, 0600 );
		$raw_evidence[ $name ] = array( 'file' => basename( $file ), 'bytes' => strlen( $bytes ), 'sha256' => hash( 'sha256', $bytes ) );
	}
	echo wp_json_encode( array(
		'result' => $before === $after ? 'OBSERVED' : 'FAIL', 'scope' => 'current-seopress-core-subset-original-adapter',
		'wordpress' => $wp_version, 'php' => PHP_VERSION, 'is_admin' => is_admin(), 'wp_admin_constant' => defined( 'WP_ADMIN' ) ? WP_ADMIN : null, 'wp_cli_defined' => defined( 'WP_CLI' ),
		'declared_fixture_request_method' => 'POST', 'declared_fixture_post_fields' => array_keys( $fixture_post_inputs ), 'rest_request' => defined( 'REST_REQUEST' ) ? REST_REQUEST : null, 'doing_ajax' => wp_doing_ajax(), 'provider_commit' => '68f606d47edd69fc638bbbaf2122836d726f1d59',
		'plugins' => $active, 'callbacks' => $callbacks, 'raw_evidence' => $raw_evidence,
		'inspection_success' => $inspection['success'], 'measurement_success' => $measurement['success'] ?? false,
		'measurement_stage' => $measurement['stage'] ?? null, 'normalize_success' => $normalize['success'] ?? null,
		'normalize_error_code' => $normalize['error_code'] ?? null, 'before' => $before, 'after' => $after,
		'all_tables_unchanged' => $before === $after, 'liveGoogleVerified' => false, 'signedMainwpVerified' => false,
		'productionModified' => false
	) ) . "\n";
} catch ( Throwable $error ) {
	fwrite( STDERR, json_encode( array( 'result' => 'FAIL', 'stage' => $stage, 'error_class' => get_class( $error ), 'identity_checks' => $identity_checks ?? null, 'error_file' => basename( $error->getFile() ), 'error_line' => $error->getLine(), 'error_sha256' => hash( 'sha256', $error->getMessage() ) ) ) . "\n" );
	exit( 1 );
}
