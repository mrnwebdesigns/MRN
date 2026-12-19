<?php
/**
 * Fixed read-only factory/context gate for the actual signed recovery fixture.
 *
 * @package MRN_MainWP_Fixture
 */

/**
 * Project complete option rows into bounded, redacted diagnostic metadata.
 *
 * @param array $rows Exact rows already used by the full table fingerprint.
 * @return array Safe identity, IDs, lengths and hashes only.
 * @throws RuntimeException When rows violate the closed diagnostic shape or budget.
 */
function mrn_seopress_diagnostic_option_rows( $rows ) {
	if ( ! is_array( $rows ) || count( $rows ) > 512 ) {
		throw new RuntimeException( 'Option diagnostic row budget' ); }
	$result = array();
	$ids    = array();
	foreach ( $rows as $row ) {
		if ( ! is_array( $row ) || count( $row ) !== 4 || array_diff( array_keys( $row ), array( 'option_id', 'option_name', 'option_value', 'autoload' ) ) || ! is_string( $row['option_name'] ?? null ) || ! is_string( $row['option_value'] ?? null ) || ! is_string( $row['autoload'] ?? null ) || ! preg_match( '/^[1-9][0-9]{0,15}$/D', (string) ( $row['option_id'] ?? '' ) ) || (int) $row['option_id'] > 9007199254740991 || strlen( $row['option_name'] ) > 191 || strlen( $row['option_value'] ) > 8388608 || ! in_array( $row['autoload'], array( 'yes', 'no', 'auto', 'auto-on', 'auto-off', 'on', 'off' ), true ) ) {
			throw new RuntimeException( 'Option diagnostic row shape' ); }
		$name   = $row['option_name'];
		$opaque = ! preg_match( '/^[A-Za-z_][A-Za-z0-9_.-]{0,190}$/D', $name ) || preg_match( '/secret|password|credential|token|nonce|auth|license|api[_-]?key|access[_-]?key|private|salt|cookie|session|(?:^|[_.-])keys?(?:$|[_.-])|[a-f0-9]{24,}|[0-9]{12,}/i', $name ) || preg_match( '/(?:^|[_.-])[A-Za-z0-9]{24,}(?:$|[_.-])|^(?=.{24,}$)(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])/', $name );
		$name   = $opaque ? 'redacted:' . hash( 'sha256', $name ) : $name;
		$id     = (int) $row['option_id'];
		if ( isset( $result[ $name ] ) || isset( $ids[ $id ] ) ) {
			throw new RuntimeException( 'Duplicate option diagnostic identity' ); }
		$ids[ $id ] = true;
		ksort( $row, SORT_STRING );
		// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_serialize -- Hash exact local diagnostic bytes; never deserialize or return them.
		$result[ $name ] = array( $id, strlen( $row['option_value'] ), hash( 'sha256', $row['option_value'] ), hash( 'sha256', serialize( $row ) ), $row['autoload'] );
	}
	ksort( $result, SORT_STRING );
	// phpcs:ignore WordPress.WP.AlternativeFunctions.json_encode_json_encode -- Pure standalone mapper serializes only validated ASCII identifiers, counts and hashes.
	if ( strlen( json_encode( $result ) ) > 49152 ) {
		throw new RuntimeException( 'Option diagnostic response budget' ); }
	return $result;
}

/**
 * Read all protected tables and exact option schema counter.
 *
 * @return array
 * @throws RuntimeException For a foreign fixture, unknown schema or budget failure.
 */
function mrn_seopress_fixture_snapshot() {
	global $wpdb;
	if ( getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) !== '1' || wp_get_environment_type() !== 'local' || DB_NAME !== 'wordpress_child' || untrailingslashit( home_url() ) !== 'https://child.fixture.example.invalid' ) {
		throw new RuntimeException( 'SEOPRESS_SNAPSHOT_OWNED' );
	}
	$option_snapshot = array();
	$option_schema   = null;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Independent complete table inventory must not use cached data.
		$tables = $wpdb->get_col( 'SHOW TABLES' );
	if ( ! is_array( $tables ) || count( $tables ) > 120 ) {
		throw new RuntimeException( 'Table budget' );
	}
		sort( $tables, SORT_STRING );
		$out = array();
	foreach ( $tables as$t ) {
		if ( ( ! preg_match( '/^[A-Za-z0-9_]+$/D', $t ) || strpos( $t, $wpdb->prefix ) !== 0 ) ) {
			throw new RuntimeException( 'Table namespace' );
		}
// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.DirectDatabaseQuery.SchemaChange -- SHOW CREATE reads the existing schema without DDL.
		$create = $wpdb->get_row( $wpdb->prepare( 'SHOW CREATE TABLE %i', $t ), ARRAY_N );
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Exact uncached rows establish the no-mutation baseline.
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM %i', $t ), ARRAY_A );
		if ( ! is_array( $rows ) || count( $rows ) > 50000 || $wpdb->last_error ) {
			throw new RuntimeException( 'Table fingerprint' );
		}
		if ( $t === $wpdb->options ) {
			$option_snapshot = mrn_seopress_diagnostic_option_rows( $rows );
			if ( preg_match_all( '/\bAUTO_INCREMENT=([0-9]+)\b/', $create[1], $m ) !== 1 ) {
				throw new RuntimeException( 'SEOPRESS_OPTION_SCHEMA_COUNTER' );
			}
			$option_schema = array(
				'autoIncrement'  => (int) $m[1][0],
				'templateSha256' => hash( 'sha256', str_replace( $m[0][0], 'AUTO_INCREMENT=<counter>', $create[1] ) ),
			);
		}
		$hashes = array_map(
			static function ( $r ) {
				return hash( 'sha256', wp_json_encode( $r, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
			},
			$rows
		);
		sort( $hashes, SORT_STRING );
		$out[ $t ] = array(
			'rows'          => count( $rows ),
			'schema_sha256' => hash( 'sha256', $create[1] ),
			'data_sha256'   => hash( 'sha256', implode( '\n', $hashes ) ),
		);
	}
		return array(
			'tableFingerprints' => $out,
			'optionSnapshot'    => $option_snapshot,
			'optionSchema'      => $option_schema,
		);
}

return static function ( $site_id, $post_id, $render_options ) {
	if ( getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) !== '1' || wp_get_environment_type() !== 'local' || untrailingslashit( home_url() ) !== 'https://child.fixture.example.invalid' || DB_NAME !== 'wordpress_child' || ! is_int( $site_id ) || $site_id < 1 || ! is_int( $post_id ) || $post_id < 1 || ! is_array( $render_options ) ) {
		throw new RuntimeException( 'Owned native recovery fixture required.' ); }
	global $wpdb;
	// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Only a parsed request path is observed, never forwarded.
	$request_uri = isset( $_SERVER['REQUEST_URI'] ) && is_string( $_SERVER['REQUEST_URI'] ) ? wp_unslash( $_SERVER['REQUEST_URI'] ) : '';
	$stage       = 'source-integrity';
	$pins        = array(
		'mrn-seopress-helper.php' => 'f05173692c235ef5543e426c09a5c2c5d9b2c647f113a0079c6834a3745da872',
		'mrn-seopress-posts.php'  => '4336234f588fa7192a46429c775daa75b7b99776f70df1274419b93920cab6b3',
		'mrn-content-parity.php'  => '0edd7d26728a8215d65a4f4c259e50c7c1899b914e6bc11e0d63b01106a2b4e7',
	);
	foreach ( $pins as$name => $sha ) {
		$p = '/tmp/' . $name;
		if ( ! is_file( $p ) || is_link( $p ) || hash_file( 'sha256', $p ) !== $sha ) {
			throw new RuntimeException( 'Pinned source required' );
		}
	}
	$before_frame = mrn_seopress_fixture_snapshot();
	$before       = $before_frame['tableFingerprints'];
	$started      = microtime( true );
	try {
		$stage               = 'real-inspection';
		$mrn_content_measure = require '/tmp/mrn-content-parity.php';
		$runner              = ( static function () use ( $mrn_content_measure ) {
			return require '/tmp/mrn-seopress-posts.php';
		} )();
		$request             = array(
			'mode'     => 'inspect',
			'site_id'  => $site_id,
			'site_url' => 'https://child.fixture.example.invalid',
			'target'   => array(
				'kind'      => 'post',
				'post_type' => 'page',
				'post_id'   => $post_id,
				'field'     => 'post_title',
			),
		);
		$inspection          = $runner( $request );
		if ( ( $inspection['success'] ?? false ) !== true ) {
			throw new RuntimeException( 'Real inspect refused' );
		}
		$stage    = 'real-parity';
		$measured = $mrn_content_measure( $post_id, $render_options );
		if ( ( $measured['success'] ?? false ) !== true ) {
			throw new RuntimeException( 'Real parity refused' );
		}
		$request['mode']           = 'normalize';
		$request['new_value']      = 'Reviewed current SEOPress title';
		$request['parity_sha256']  = $measured['sha256'];
		$request['parity_options'] = $render_options;
		$stage                     = 'read-only-helper-factory';
		$factory                   = require '/tmp/mrn-seopress-helper.php';
		$compat                    = $factory( $request, $inspection );
		$result                    = array(
			'result'          => is_array( $compat ) ? 'PASS' : 'FAIL',
			'stage'           => $stage,
			'compatible'      => is_array( $compat ),
			'prepared'        => is_array( $compat ) ? $compat['prepared'] : null,
			'realInspection'  => true,
			'realParity'      => true,
			'elapsedSeconds'  => microtime( true ) - $started,
			'closuresInvoked' => false,
		);
	} catch ( Throwable $e ) {
		$result = array(
			'result'             => 'FAIL',
			'stage'              => $stage,
			'errorClass'         => get_class( $e ),
			'errorMessageSha256' => hash( 'sha256', $e->getMessage() ),
			'sourceLine'         => $e->getLine(),
			'sourceBasename'     => basename( $e->getFile() ),
		);
	}
	$after_frame                  = mrn_seopress_fixture_snapshot();
	$after                        = $after_frame['tableFingerprints'];
	$result['fingerprintsBefore'] = $before;
	$result['fingerprintsAfter']  = $after;
	$result['optionSnapshot']     = $after_frame['optionSnapshot'];
	$result['optionSchema']       = $after_frame['optionSchema'];
	$result['runtimeCoreSources'] = MRN_Seopress_Operational_Observer::sources();
	$result['allTablesUnchanged'] = $before === $after;
	if ( ! $result['allTablesUnchanged'] ) {
		$result['result'] = 'FAIL';
	}
	$result['scope']        = 'signed-native-seopress-factory-preflight-only';
	$result['sourceCommit'] = '32cd685e1d50ae7edce98d553446499e9138e08c';
	$result['requestPath']  = wp_parse_url( $request_uri, PHP_URL_PATH );
	$result['isAdmin']      = is_admin();
	$result['doingAjax']    = wp_doing_ajax();
	$tags                   = array( 'pre_post_update', 'wp_insert_post_data', 'save_post', 'save_post_page', 'wp_after_insert_post', 'transition_post_status', 'post_updated', 'edit_post', 'edit_post_page', 'wp_insert_post', 'publish_page', 'publish_post', 'seopress_pro_significant_kw_render_content', 'seopress_pro_significant_kw_disable_shortcode', 'seopress_pro_significant_kw_content', 'seopress_pro_minimum_length_content_linking', 'seopress_pro_stop_words_languages_supported_keywords', 'seopress_pro_significant_keyword_min_length', 'seopress_pro_video_sitemap_content', 'seopress_pro_youtube_video_autofill', 'seopress_watcher_slug_change_can_create_notification', 'seopress_automatic_redirect_cpt', 'the_post', 'sanitize_text_field' );
	foreach ( array( 'post_title', 'post_content', 'post_excerpt', 'post_name' ) as $f ) {
		$tags[] = $f . '_save_pre';
		$tags[] = 'pre_' . $f;
	} $tags    = array_unique( $tags );
	$callbacks = array();
	$core      = 0;
	global $wp_filter;
	foreach ( $tags as $tag ) {
		if ( ! isset( $wp_filter[ $tag ] ) ) {
			continue;
		}
		foreach ( $wp_filter[ $tag ]->callbacks as $priority => $entries ) {
			foreach ( $entries as $entry ) {
				$f          = $entry['function'];
					$class  = null;
					$method = null;
				try {
					if ( is_array( $f ) ) {
								$class = is_object( $f[0] ) ? get_class( $f[0] ) : $f[0];
						$method        = $f[1];
						$r             = new ReflectionMethod( $class, $method );
					} elseif ( is_string( $f ) && strpos( $f, '::' ) !== false ) {
						list($class, $method) = explode( '::', $f, 2 );
						$r                    = new ReflectionMethod( $class, $method );
					} elseif ( is_object( $f ) && ! ( $f instanceof Closure ) ) {
						$class  = get_class( $f );
						$method = '__invoke';
						$r      = new ReflectionMethod( $class, $method );
					} else {
						$r      = new ReflectionFunction( $f );
						$method = is_string( $f ) ? $f : 'closure';
					}
					$file = $r->getFileName();
					if ( ! $file || strpos( $file, WP_PLUGIN_DIR . '/' ) !== 0 ) {
						++$core;
						continue;
					}
					$callbacks[] = array(
						'hook'          => $tag,
						'priority'      => (int) $priority,
						'accepted_args' => (int) $entry['accepted_args'],
						'class'         => $class,
						'method'        => $method,
						'file'          => substr( $file, strlen( WP_PLUGIN_DIR ) + 1 ),
						'source_sha256' => hash_file( 'sha256', $file ),
					);
					if ( count( $callbacks ) > 100 ) {
						throw new RuntimeException( 'Context callback budget exceeded' );
					}
				} catch ( ReflectionException $e ) {
					throw new RuntimeException( 'Context reflection unavailable' );
				}
			}
		}
	}
	$result['context']                   = array(
		'requestPath'    => wp_parse_url( $request_uri, PHP_URL_PATH ),
		'is_admin'       => is_admin(),
		'doing_ajax'     => wp_doing_ajax(),
		'wp_cli'         => defined( 'WP_CLI' ) ? WP_CLI : null,
		'rest_request'   => defined( 'REST_REQUEST' ) ? REST_REQUEST : null,
		'sapi'           => PHP_SAPI,
		'php'            => PHP_VERSION,
		'wordpress'      => get_bloginfo( 'version' ),
		'plugins_loaded' => did_action( 'plugins_loaded' ),
		'init'           => did_action( 'init' ),
		'admin_init'     => did_action( 'admin_init' ),
		'callbacks'      => $callbacks,
	);
	$result['protectedEditingQualified'] = false;
	return $result;
};
