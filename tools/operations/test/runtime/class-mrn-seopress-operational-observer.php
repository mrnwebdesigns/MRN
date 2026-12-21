<?php
/**
 * Nonproduct metadata observer outside the captured WordPress profile.
 *
 * @package MRN_MainWP_Fixture
 */

// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_fopen, WordPress.WP.AlternativeFunctions.file_system_operations_fwrite, WordPress.WP.AlternativeFunctions.file_system_operations_fclose -- Descriptor-bound private fixture journals require locks, bounded reads and inode custody; WP_Filesystem does not provide that contract.
/** Observe existing operations without authorizing or changing them. */
final class MRN_Seopress_Operational_Observer {
	const DIR          = '/fixture-control/seopress-operations';
	const CHILD_SOURCE = 'b5f011fd4fbf367dda72ad793a8885475551112248b7494d93667a7bba9e8656';
	const CORE         = array(
		'theme.php'                      => 'b32dd01a7df72ad34fd6770ace7db730759fc0e5bd06b9ed82a3c7c92da428e9',
		'global-styles-and-settings.php' => '45b501595e73a72b29719b141ff27b8c8b926409052f3e6ec6c5e957bdbaddfb',
	);
	/**
	 * Exact metadata captured before an observed update.
	 *
	 * @var array
	 */
	private static $before = array();
	/**
	 * Non-secret nonce hashes for actual pending native calls.
	 *
	 * @var array
	 */
	private static $pending = array();
	/**
	 * Check fixed disposable environment.
	 *
	 * @return bool
	 */
	public static function owned() {
		return getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) === '1' && function_exists( 'wp_get_environment_type' ) && wp_get_environment_type() === 'local';
	}
	/**
	 * Read exact metadata without a cache.
	 *
	 * @param string $name Option identity.
	 * @return array|null
	 * @throws RuntimeException For failed or malformed reads.
	 */
	public static function row( $name ) {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Exact prepared read is an independent fixture observation.
		$r = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM %i WHERE option_name=%s', $wpdb->options, $name ), ARRAY_A );
		if ( $wpdb->last_error ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_ROW_READ' );
		}
		if ( null === $r ) {
			return null;
		}
		if ( ! is_array( $r ) || count( $r ) !== 4 || ! is_string( $r['option_value'] ?? null ) ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_ROW_SHAPE' );
		}
		ksort( $r, SORT_STRING );
		// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_serialize -- Exact SQL scalar rows are hashed only, never deserialized or returned.
		return array( (int) $r['option_id'], strlen( $r['option_value'] ), hash( 'sha256', $r['option_value'] ), hash( 'sha256', serialize( $r ) ), $r['autoload'] );
	}
	/**
	 * Append only closed metadata to a private descriptor.
	 *
	 * @param string $role Fixed role.
	 * @param array  $event Metadata.
	 * @return void
	 * @throws RuntimeException For custody or budget failure.
	 */
	public static function journal( $role, $event ) {
		if ( ! in_array( $role, array( 'child', 'dashboard', 'child-query' ), true ) ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_ROLE' );
		}
		$dir  = self::DIR;
		$path = $dir . '/' . $role . '.jsonl';
		$d    = lstat( $dir );
		$s    = lstat( $path );
		if ( is_link( $dir ) || ! is_dir( $dir ) || 0700 !== ( $d['mode'] & 0777 ) || is_link( $path ) || ! is_file( $path ) || 0600 !== ( $s['mode'] & 0777 ) || 1 !== $s['nlink'] || $s['uid'] !== $d['uid'] ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_CUSTODY' );
		}
		$f = fopen( $path, 'r+b' );
		if ( ! $f ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_OPEN' );
		}
		try {
			if ( ! flock( $f, LOCK_EX ) ) {
				throw new RuntimeException( 'SEOPRESS_OBSERVER_LOCK' );
			}
			$a = fstat( $f );
			if ( $a['ino'] !== $s['ino'] || $a['dev'] !== $s['dev'] || 1 !== $a['nlink'] || $a['size'] > 524288 || 0600 !== ( $a['mode'] & 0777 ) || $a['uid'] !== $d['uid'] ) {
				throw new RuntimeException( 'SEOPRESS_OBSERVER_FILE' );
			}
			// phpcs:ignore WordPress.WP.AlternativeFunctions.json_encode_json_encode -- Closed metadata journal may be used before WordPress APIs initialize.
			$b = json_encode( $event, JSON_UNESCAPED_SLASHES );
			if ( ! is_string( $b ) || strlen( $b ) > 2048 || $a['size'] + strlen( $b ) + 1 > 524288 ) {
				throw new RuntimeException( 'SEOPRESS_OBSERVER_BUDGET' );
			}
			fseek( $f, 0, SEEK_END );
			if ( fwrite( $f, $b . "\n" ) !== strlen( $b ) + 1 || ! fflush( $f ) ) {
				throw new RuntimeException( 'SEOPRESS_OBSERVER_WRITE' );
			}
		} finally {
			flock( $f, LOCK_UN );
			fclose( $f );}
	}
	/**
	 * Verify the two actual runtime core writers.
	 *
	 * @return array
	 * @throws RuntimeException For source mismatch.
	 */
	public static function sources() {
		$out = array();
		foreach ( self::CORE as$n => $sha ) {
			$p = ABSPATH . WPINC . '/' . $n;
			if ( ! is_file( $p ) || is_link( $p ) || hash_file( 'sha256', $p ) !== $sha ) {
				throw new RuntimeException( 'SEOPRESS_RUNTIME_CORE_SOURCE' );
			}$out[ $n ] = $sha;
		}return $out;
	}
	/**
	 * Attribute only two known native cache writers.
	 *
	 * @param string $name Option identity.
	 * @return array|null
	 */
	public static function writer( $name ) {
		$map = array(
			'theme_mods_mrn-qa-fixture'       => array( 'wp_get_custom_css_post', 'theme.php' ),
			'_transient_wp_styles_for_blocks' => array( 'wp_add_global_styles_for_blocks', 'global-styles-and-settings.php' ),
		);
		if ( ! isset( $map[ $name ] ) ) {
			return null;
		}
		list($function, $file) = $map[ $name ];
		$seen                  = false;
		// phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace -- Bounded fixture source attribution excludes all arguments.
		foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 32 )as$f ) {
			if ( ( $f['function'] ?? null ) === $function ) {
				$seen = true;
			}
		}
		if ( ! $seen ) {
			return null;
		}
		$r = new ReflectionFunction( $function );
		$p = $r->getFileName();
		if ( ABSPATH . WPINC . '/' . $file !== $p || hash_file( 'sha256', $p ) !== self::CORE[ $file ] ) {
			return null;
		}
		return array(
			'function'     => $function,
			'source'       => $file,
			'sourceSha256' => self::CORE[ $file ],
		);
	}
	/**
	 * Observe unchanged filter input and exact old row.
	 *
	 * @param mixed  $value Original value.
	 * @param string $name Option identity.
	 * @param mixed  $old Original old value.
	 * @return mixed
	 * @throws RuntimeException For a foreign fixture.
	 */
	public static function before( $value, $name, $old ) {
		unset( $old );
		if ( ! self::owned() ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_OWNED' );
		}
		self::$before[ $name ] = array(
			'row'    => self::row( $name ),
			'writer' => self::writer( $name ),
		);
		return $value;
	}
	/**
	 * Observe completed update.
	 *
	 * @param string $name Option identity.
	 * @param mixed  $old Original old value.
	 * @param mixed  $value Original value.
	 * @return void
	 */
	public static function updated( $name, $old, $value ) {
		unset( $old, $value );
		$b = self::$before[ $name ] ?? null;
		unset( self::$before[ $name ] );
		self::journal(
			'child',
			array(
				'kind'             => 'updated',
				'optionNameSha256' => hash( 'sha256', $name ),
				'cacheName'        => in_array( $name, array( 'theme_mods_mrn-qa-fixture', '_transient_wp_styles_for_blocks' ), true ) ? $name : null,
				'before'           => $b['row'] ?? null,
				'after'            => self::row( $name ),
				'writer'           => $b['writer'] ?? null,
			)
		);
	}
	/**
	 * Retain exact metadata before deletion; deletion never qualifies.
	 *
	 * @param string $name Option identity.
	 * @return void
	 */
	public static function deleting( $name ) {
		self::$before[ $name ] = array( 'row' => self::row( $name ) );}
	/**
	 * Record deletion for mandatory rejection.
	 *
	 * @param string $name Option identity.
	 * @return void
	 */
	public static function deleted( $name ) {
		$b = self::$before[ $name ] ?? null;
		unset( self::$before[ $name ] );
		self::journal(
			'child',
			array(
				'kind'             => 'deleted',
				'optionNameSha256' => hash( 'sha256', $name ),
				'before'           => $b['row'] ?? null,
			)
		);}
	/**
	 * Observe an existing insert after native signature verification.
	 *
	 * @param string $name Option identity.
	 * @param mixed  $value Original value.
	 * @return void
	 * @throws RuntimeException For a foreign fixture.
	 */
	public static function added( $name, $value ) {
	// phpcs:disable WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized, WordPress.Security.ValidatedSanitizedInput.MissingUnslash -- Read-only observation after real pinned MainWP authentication; original packets and authentication are never changed.
		if ( ! self::owned() ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_OWNED' );
		}
		$event = array(
			'kind'             => 'added',
			'optionNameSha256' => hash( 'sha256', $name ),
			'row'              => self::row( $name ),
		);

		$text = is_string( $_POST['mainwpsignature'] ?? null ) ? rawurldecode( wp_unslash( $_POST['mainwpsignature'] ) ) : '';
		// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode -- Decode the already-authenticated native wire identity for hashing only; never execute or emit it.
		$bytes   = strlen( $text ) <= 8192 ? base64_decode( $text, true ) : false;
		$nonce   = is_string( $_POST['nonce'] ?? null ) ? wp_unslash( $_POST['nonce'] ) : null;
		$connect = is_string( $_POST['data_signature'] ?? null ) ? json_decode( rawurldecode( wp_unslash( $_POST['data_signature'] ) ), true ) : null;
		$packet  = is_string( $_POST['request'] ?? null ) && strlen( $_POST['request'] ) <= 393216 ? json_decode( wp_unslash( $_POST['request'] ), true ) : null;
		$ref     = $packet['request_ref'] ?? null;
		$stack   = false;
  // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace -- Fixed native authentication callsite only; arguments never observed.
		foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 24 )as$f ) {
			if ( ( $f['class'] ?? null ) === 'MainWP\\Child\\MainWP_Connect' && ( $f['function'] ?? null ) === 'verify_authed_request' ) {
				$stack = true;
			}
		}
		$core = WP_PLUGIN_DIR . '/mainwp-child/class/class-mainwp-connect.php';
		if ( $stack && is_file( $core ) && ! is_link( $core ) && self::CHILD_SOURCE === hash_file( 'sha256', $core ) && ! is_array( $connect ) && is_string( $bytes ) && strlen( $bytes ) >= 128 && strlen( $bytes ) <= 4096 && is_string( $nonce ) && preg_match( '/^[a-f0-9]{32}$/D', $nonce ) && is_string( $ref ) && preg_match( '/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D', $ref ) && 'mainwp_child_request_id_' . hash( 'sha256', $bytes ) === $name && ( $_POST['function'] ?? null ) === 'code_snippet' && ( $_POST['action'] ?? null ) === 'run_snippet_v2' && ( $packet['protocol_version'] ?? null ) === 2 && ( $packet['type'] ?? null ) === 'R' && is_int( $value ) && $value >= floor( $_SERVER['REQUEST_TIME_FLOAT'] ?? time() ) && $value <= time() ) {
			$event['kind'] = 'replay';
			$event        += array(
				'signatureMode'            => 'native-legacy',
				'signatureBytesSha256'     => hash( 'sha256', $bytes ),
				'nonceSha256'              => hash( 'sha256', $nonce ),
				'requestRefSha256'         => hash( 'sha256', $ref ),
				'createdAt'                => $value,
				'requestStartedAt'         => (int) floor( $_SERVER['REQUEST_TIME_FLOAT'] ?? time() ),
				'function'                 => 'code_snippet',
				'verifiedCoreSourceSha256' => self::CHILD_SOURCE,
			);
		}

		if ( ( $event['kind'] ?? null ) !== 'replay' && $stack && is_file( $core ) && ! is_link( $core ) && self::CHILD_SOURCE === hash_file( 'sha256', $core ) && ! is_array( $connect ) && is_string( $bytes ) && strlen( $bytes ) >= 128 && strlen( $bytes ) <= 4096 && is_string( $nonce ) && preg_match( '/^[a-f0-9]{32}$/D', $nonce ) && 'mainwp_child_request_id_' . hash( 'sha256', $bytes ) === $name && ( $_POST['function'] ?? null ) === 'extra_execution' && self::stack_params(
			array(
				'mrn_stack_report_action' => $_POST['mrn_stack_report_action'] ?? null,
				'optimize'                => $_POST['optimize'] ?? null,
			)
		) && ! array_diff( array_keys( $_POST ), array( 'user', 'function', 'nonce', 'mainwpver', 'mainwpsignature', 'sign_algo', 'verifylib', 'mrn_stack_report_action', 'optimize' ) ) && is_int( $value ) && $value >= floor( $_SERVER['REQUEST_TIME_FLOAT'] ?? time() ) && $value <= time() ) {
			$event['kind'] = 'replay';
			$event        += array(
				'signatureMode'            => 'native-legacy',
				'signatureBytesSha256'     => hash( 'sha256', $bytes ),
				'nonceSha256'              => hash( 'sha256', $nonce ),
				'createdAt'                => $value,
				'requestStartedAt'         => (int) floor( $_SERVER['REQUEST_TIME_FLOAT'] ?? time() ),
				'function'                 => 'extra_execution',
				'nativeContract'           => 'stack-runtime-report',
				'requestBindingSha256'     => hash( 'sha256', 'extra_execution:mrn_stack_report_action=report:optimize=1' ),
				'verifiedCoreSourceSha256' => self::CHILD_SOURCE,
			);
		}

		if ( ( $event['kind'] ?? null ) !== 'replay' ) {
			$action = is_string( $_POST['function'] ?? null ) && strlen( $_POST['function'] ) <= 64 ? wp_unslash( $_POST['function'] ) : '';
			$event += array(
				'nativeAction'              => in_array( $action, array( 'code_snippet', 'stats' ), true ) ? $action : 'withheld',
				'nativeActionSha256'        => hash( 'sha256', $action ),
				'verifiedNativeLegacyFrame' => $stack && is_file( $core ) && self::CHILD_SOURCE === hash_file( 'sha256', $core ),
			);
		}
		self::journal( 'child', $event );
	// phpcs:enable WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized, WordPress.Security.ValidatedSanitizedInput.MissingUnslash
	}

	/** Match only the frozen provider's read-only Stack report parameters.
	 *
	 * @param array $params Original parameters.
	 * @return bool
	 */
	public static function stack_params( $params ) {
		if ( ! is_array( $params ) ) {
			return false;
		}$keys = array_keys( $params );
		sort( $keys, SORT_STRING );
		return array( 'mrn_stack_report_action', 'optimize' ) === $keys && ( $params['mrn_stack_report_action'] ?? null ) === 'report' && in_array( $params['optimize'] ?? null, array( 1, '1' ), true );
	}
	/** Prove the original installed provider read method is the caller.
	 *
	 * @return bool
	 */
	public static function stack_caller() {
		$seen = false;
	 // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace -- Exact fixture read caller, never arguments.
		foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 24 )as$f ) {
			if ( ( $f['class'] ?? null ) === 'MRN_MainWP_Operations_API' && ( $f['function'] ?? null ) === 'get_stack_runtime_report' ) {
				$seen = true;
			}
		}
		if ( ! $seen ) {
			return false;
		}$r = new ReflectionMethod( 'MRN_MainWP_Operations_API', 'get_stack_runtime_report' );
		$p  = $r->getFileName();
		return is_string( $p ) && is_file( $p ) && ! is_link( $p ) && hash_file( 'sha256', $p ) === '88a533875478feef3601988ef03c033fb92e9c123cbccc3ae855ca3cb870ba75';
	}
	/** Recognize only the pinned fixture's absent Stack handler response.
	 *
	 * @param mixed $information Actual Core-decoded response.
	 * @return bool
	 */
	public static function empty_stack_response( $information ) {
		if ( ! is_array( $information ) ) {
			return false;
		}$keys = array_keys( $information );
		sort( $keys, SORT_STRING );
		return array() === $keys || ( array( 'fetch_url_output' ) === $keys && is_array( $information['fetch_url_output'] ) );
	}
	/** Recognize the real read-error envelope without inventing a status.
	 *
	 * @param mixed $information Actual Core-decoded response.
	 * @return bool
	 */
	public static function snippet_read_error( $information ) {
		if ( ! is_array( $information ) ) {
			return false;
		}$copy = $information;
		unset( $copy['fetch_url_output'] );
		$keys = array_keys( $copy );
		sort( $keys, SORT_STRING );
		return array( 'error_code', 'request_ref', 'success', 'warning_codes' ) === $keys && false === $copy['success'] && is_string( $copy['request_ref'] ) && in_array( $copy['error_code'], array( 'invalid_request', 'execution_failed' ), true ) && array() === $copy['warning_codes'] && ( ! array_key_exists( 'fetch_url_output', $information ) || is_array( $information['fetch_url_output'] ) );
	}
	/**
	 * Attribute only fixed, source-pinned native dispatch callers.
	 *
	 * @return array Closed metadata; unknown callers and arguments are never emitted.
	 */
	public static function native_callers() {
		$known  = array(
			'MainWP\\Dashboard\\MainWP_Sync::sync_site'    => array( 'sync-site', 'class/class-mainwp-sync.php', '2f581eaabfa9cc96a79a1a79bb0b397d8c2ed0d537a594a57aca802571d20460' ),
			'MainWP\\Dashboard\\MainWP_Sync::sync_website' => array( 'sync-website', 'class/class-mainwp-sync.php', '2f581eaabfa9cc96a79a1a79bb0b397d8c2ed0d537a594a57aca802571d20460' ),
			'MainWP\\Dashboard\\MainWP_System_Cron_Jobs::cron_updates_check' => array( 'scheduled-sync', 'class/class-mainwp-system-cron-jobs.php', '1e26ea959f0e89909d9b013adc5a88659bf3359f3c68449d611b32bf4ab6e752' ),
			'MainWP\\Dashboard\\MainWP_Site_Url_Corrector::verify_candidate_url' => array( 'url-correction-probe', 'class/class-mainwp-site-url-corrector.php', '4f0606dd6174f6f1a6502a9864ee4f6689fcf11f4204f40965fc528169d6cb85' ),
			'MainWP\\Dashboard\\MainWP_Abilities_Sites::execute_sync_sites' => array( 'sync-ability', 'includes/abilities/class-mainwp-abilities-sites.php', 'cbf2e5d63093221cc3c7141fea4d6009c4dfe258fb0e7291d200c967d1c89534' ),
		);
		$result = array();
		// phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace -- Fixed method identities only; no arguments, request parameters or arbitrary source paths.
		foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 24 ) as $frame ) {
			$key = ( $frame['class'] ?? '' ) . '::' . ( $frame['function'] ?? '' );
			if ( ! isset( $known[ $key ] ) || isset( $result[ $key ] ) ) {
				continue;
			}
			$pin    = $known[ $key ];
			$actual = null;
			try {
				$method   = new ReflectionMethod( $frame['class'], $frame['function'] );
				$file     = $method->getFileName();
				$expected = defined( 'WP_PLUGIN_DIR' ) ? WP_PLUGIN_DIR . '/mainwp/' . $pin[1] : null;
				if ( is_string( $expected ) && $file === $expected && is_file( $file ) && ! is_link( $file ) ) {
					$actual = hash_file( 'sha256', $file );
				}
			} catch ( ReflectionException $ignored ) {
				$ignored = null; // No diagnostic exception content or unverified source is emitted.
			}
			$result[ $key ] = array(
				'caller'         => $pin[0],
				'sourceSha256'   => is_string( $actual ) ? $actual : null,
				'sourceVerified' => $actual === $pin[2],
			);
		}
		return array_values( $result );
	}
	/**
	 * Retain unknown native intent without admitting it to the read contract.
	 *
	 * @param array  $data Original data.
	 * @param object $website Exact owned site.
	 * @param string $what Original action.
	 * @param bool   $verified Existing signature requirement.
	 * @return void
	 */
	public static function unadmitted_sender( $data, $website, $what, $verified ) {
		$action   = is_string( $what ) && strlen( $what ) <= 64 ? $what : '';
		$nonce    = is_array( $data ) ? ( $data['nonce'] ?? null ) : null;
		$id       = $website->id ?? null;
		$valid_id = ( is_int( $id ) || ( is_string( $id ) && preg_match( '/^[1-9][0-9]{0,15}$/D', $id ) ) ) && (int) $id > 0 && (int) $id <= 9007199254740991;
		self::journal(
			'dashboard',
			array(
				'kind'                     => 'native-unadmitted-sender',
				'nativeAction'             => in_array( $action, array( 'stats', 'extra_execution' ), true ) ? $action : 'withheld',
				'nativeActionSha256'       => hash( 'sha256', $action ),
				'siteId'                   => $valid_id ? (int) $id : null,
				'nonceSha256'              => is_string( $nonce ) && preg_match( '/^[a-f0-9]{32}$/D', $nonce ) ? hash( 'sha256', $nonce ) : null,
				'verifySignatureRequested' => is_bool( $verified ) ? $verified : null,
				'dataFunctionMatches'      => is_array( $data ) && ( $data['function'] ?? null ) === $what,
				'doingCron'                => defined( 'DOING_CRON' ) && true === DOING_CRON,
				'wpCli'                    => defined( 'WP_CLI' ) && true === WP_CLI,
				'callers'                  => self::native_callers(),
			)
		);
	}
	/**
	 * Observe original sender input without changing it.
	 *
	 * @param array  $data Original data.
	 * @param object $website Exact site.
	 * @param string $what Native action.
	 * @param array  $params Original parameters.
	 * @param bool   $verified Existing signature requirement.
	 * @return array
	 * @throws RuntimeException For invalid or duplicate native binding.
	 */
	public static function sender( $data, $website, $what, $params, $verified ) {
		if ( ! self::owned() || ! is_object( $website ) || rtrim( $website->url ?? '', '/' ) !== 'https://child.fixture.example.invalid' ) {
			return $data;
		}
		$is_stack = 'extra_execution' === $what && self::stack_params( $params ) && self::stack_caller();
		if ( 'code_snippet' !== $what && ! $is_stack ) {
			self::unadmitted_sender( $data, $website, $what, $verified );
			return $data;
		}
		$nonce  = $data['nonce'] ?? null;
		$packet = is_array( $params ) && is_string( $params['request'] ?? null ) ? json_decode( $params['request'], true ) : null;
		if ( false !== $verified || ! is_string( $nonce ) || ! preg_match( '/^[a-f0-9]{32}$/D', $nonce ) || ( ! $is_stack && ! is_string( $packet['request_ref'] ?? null ) ) ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_NATIVE_SENDER' );
		}
		$key = $is_stack ? 'stack-runtime-report' : hash( 'sha256', $params['request'] );
		if ( isset( self::$pending[ $key ] ) ) {
			try {
				self::journal(
					'dashboard',
					array(
						'kind'             => 'observer-refused',
						'stage'            => 'sender-duplicate',
						'packetSha256'     => $is_stack ? hash( 'sha256', 'extra_execution:mrn_stack_report_action=report:optimize=1' ) : $key,
						'nonceSha256'      => hash( 'sha256', $nonce ),
						'requestRefSha256' => is_string( $packet['request_ref'] ?? null ) ? hash( 'sha256', $packet['request_ref'] ) : null,
					)
				);
			} catch ( Throwable $ignored ) {
				$ignored = null;/* Preserve mandatory refusal. */}
			throw new RuntimeException( 'SEOPRESS_OBSERVER_DUPLICATE_REQUEST' );
		}
		self::$pending[ $key ] = array(
			'nonceSha256' => hash( 'sha256', $nonce ),
			'siteId'      => (int) $website->id,
			'function'    => $what,
		);
		if ( $is_stack ) {
			self::$pending[ $key ] += array(
				'nativeContract'       => 'stack-runtime-report',
				'requestBindingSha256' => hash( 'sha256', 'extra_execution:mrn_stack_report_action=report:optimize=1' ),
				'callerSourceSha256'   => '88a533875478feef3601988ef03c033fb92e9c123cbccc3ae855ca3cb870ba75',
			);
		} else {
			self::$pending[ $key ]['requestRefSha256'] = hash( 'sha256', $packet['request_ref'] );
		}
		return $data;
	}

	/**
	 * Correlate actual native response including typed denial.
	 *
	 * @param object $website Exact site.
	 * @param array  $information Original response.
	 * @param string $what Native action.
	 * @param array  $params Original parameters.
	 * @param array  $others Original metadata.
	 * @return void
	 * @throws RuntimeException For unbound response.
	 */
	public static function returned( $website, $information, $what, $params, $others ) {
		unset( $others );
		if ( ! is_object( $website ) || rtrim( $website->url ?? '', '/' ) !== 'https://child.fixture.example.invalid' ) {
			return;
		}
		$is_stack = 'extra_execution' === $what && self::stack_params( $params ) && self::stack_caller();
		if ( 'code_snippet' !== $what && ! $is_stack ) {
			return;
		}
		$key     = $is_stack ? 'stack-runtime-report' : ( is_string( $params['request'] ?? null ) ? hash( 'sha256', $params['request'] ) : '' );
		$pending = self::$pending[ $key ] ?? null;
		unset( self::$pending[ $key ] );
		$current_id = $website->id ?? null;
		$same_site  = is_array( $pending ) && ( is_int( $current_id ) || ( is_string( $current_id ) && preg_match( '/^[1-9][0-9]{0,15}$/D', $current_id ) ) ) && (int) $current_id > 0 && $pending['siteId'] === (int) $current_id;
		if ( $same_site && $is_stack && self::empty_stack_response( $information ) ) {
			self::journal(
				'dashboard',
				array(
					'kind'                  => 'native-return',
					'responseShape'         => 'stack-report-empty',
					'outputMetadataPresent' => array_key_exists( 'fetch_url_output', $information ),
				) + $pending
			);
			return;
		}
		$same_ref = $same_site && is_array( $information ) && is_string( $information['request_ref'] ?? null ) && hash( 'sha256', $information['request_ref'] ) === ( $pending['requestRefSha256'] ?? null );
		if ( ! $is_stack && $same_ref && self::snippet_read_error( $information ) ) {
			self::journal(
				'dashboard',
				array(
					'kind'                  => 'native-return',
					'responseShape'         => 'snippet-v2-read-error',
					'transportSuccess'      => false,
					'errorCode'             => $information['error_code'],
					'warningCodes'          => array(),
					'outputMetadataPresent' => array_key_exists( 'fetch_url_output', $information ),
				) + $pending
			);
			return;
		}
		if ( ! $is_stack && $same_ref && ( $information['success'] ?? null ) === true && in_array( $information['status'] ?? null, array( 'succeeded', 'failed' ), true ) ) {
			self::journal(
				'dashboard',
				array(
					'kind'             => 'native-return',
					'status'           => $information['status'],
					'transportSuccess' => true,
				) + $pending
			);
			return;
		}
		$view = is_array( $information ) ? $information : array();
		try {
			self::journal(
				'dashboard',
				array(
					'kind'                  => 'observer-refused',
					'stage'                 => 'return-shape',
					'pendingFound'          => is_array( $pending ),
					'nonceSha256'           => $pending['nonceSha256'] ?? null,
					'requestRefSha256'      => $pending['requestRefSha256'] ?? null,
					'responseType'          => gettype( $information ),
					'successType'           => gettype( $view['success'] ?? null ),
					'status'                => in_array( $view['status'] ?? null, array( 'succeeded', 'failed' ), true ) ? $view['status'] : 'withheld',
					'returnedReferenceType' => gettype( $view['request_ref'] ?? null ),
					'referenceMatches'      => $same_ref,
				)
			);
		} catch ( Throwable $ignored ) {
			$ignored = null;/* Preserve mandatory refusal. */}
		throw new RuntimeException( 'SEOPRESS_OBSERVER_NATIVE_RETURN' );
	}

	/**
	 * Observe fixed query attempts; never change SQL or read the database.
	 *
	 * @param mixed $sql Original query.
	 * @return mixed Exact original query, including every diagnostic failure.
	 */
	public static function content_query( $sql ) {
		static $sequence = 0;
		try {
			// phpcs:disable WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized, WordPress.Security.ValidatedSanitizedInput.MissingUnslash -- Original authenticated packet is inspected only for a closed hashed fixture identity; never changed or forwarded.
			if ( ! self::owned() || ( $_SERVER['HTTP_HOST'] ?? null ) !== 'child.fixture.example.invalid' || ( $_POST['function'] ?? null ) !== 'code_snippet' || ( $_POST['action'] ?? null ) !== 'run_snippet_v2' || ! is_string( $_POST['request'] ?? null ) || strlen( $_POST['request'] ) > 393216 || ! is_string( $sql ) || strlen( $sql ) > 1048576 ) {
				return $sql;
			}
			$packet = json_decode( wp_unslash( $_POST['request'] ), true );
			$ref    = $packet['request_ref'] ?? null;
			if ( ( $packet['protocol_version'] ?? null ) !== 2 || ( $packet['type'] ?? null ) !== 'R' || ( $packet['slug'] ?? null ) !== 'mrn_content_ops' || ! is_string( $ref ) || ! preg_match( '/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D', $ref ) ) {
				return $sql;
			}
			// phpcs:enable WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized, WordPress.Security.ValidatedSanitizedInput.MissingUnslash
			$pins = array(
				'/tmp/mrn-seopress-posts.php' => '4336234f588fa7192a46429c775daa75b7b99776f70df1274419b93920cab6b3',
				'/tmp/mrn-seopress-helper.php' => 'f05173692c235ef5543e426c09a5c2c5d9b2c647f113a0079c6834a3745da872',
				'/tmp/mrn-content-parity.php' => '0edd7d26728a8215d65a4f4c259e50c7c1899b914e6bc11e0d63b01106a2b4e7',
			);
			foreach ( $pins as $path => $digest ) {
				if ( ! is_file( $path ) || is_link( $path ) || hash_file( 'sha256', $path ) !== $digest ) {
					return $sql;
				}
			}
			$class  = null;
			$target = false;
			if ( preg_match( '/^SELECT meta_key, meta_value FROM wp_postmeta WHERE post_id = ([1-9][0-9]*) ORDER BY meta_id LIMIT 2001$/D', $sql, $match ) ) {
				$class = 'parity-meta';
				$target = '5' === $match[1];
			} elseif ( preg_match( "/^SELECT option_name, CASE WHEN OCTET_LENGTH\\(option_value\\) <= 262144 THEN option_value ELSE NULL END AS option_value FROM wp_options WHERE option_name IN \\('seopress_instant_indexing_option_name','seopress_can_post_redirect','seopress_advanced_option_name','seopress_toggle','_transient__seopress_freeze_dates_([1-9][0-9]*)','_transient_timeout__seopress_freeze_dates_\\1'\\) ORDER BY option_name(?: FOR UPDATE)?$/D", $sql, $match ) ) {
				$class = 'compat-settings';
				$target = '5' === $match[1];
			} elseif ( preg_match( '/^SELECT id, post_id, word, count, tf \+ 0e0 AS tf FROM \x60wp_seopress_significant_keywords\x60 ORDER BY id LIMIT 50001(?: FOR UPDATE)?$/D', $sql ) ) {
				$class = 'compat-keywords';
			} elseif ( preg_match( '/^UPDATE \x60wp_posts\x60 SET [\s\S]+ WHERE \x60ID\x60 = ([1-9][0-9]*)$/D', $sql, $match ) ) {
				$class = 'target-post-update';
				$target = '5' === $match[1];
			} elseif ( in_array( $sql, array( 'ROLLBACK', 'COMMIT' ), true ) ) {
				$class = 'ROLLBACK' === $sql ? 'transaction-rollback' : 'transaction-commit';
			}
			if ( null === $class || $sequence >= 64 ) {
				return $sql;
			}
			$save = false;
			// phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace -- Two fixed function identities only; never arguments or paths.
			foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 32 ) as $frame ) {
				if ( in_array( $frame['function'] ?? null, array( 'wp_update_post', 'wp_insert_post' ), true ) ) {
					$save = true;
				}
			}
			++$sequence;
			self::journal(
				'child-query',
				array(
					'schema' => 1,
					'kind' => 'content-query-attempt',
					'requestRefSha256' => hash( 'sha256', $ref ),
					'sequence' => $sequence,
					'sqlClass' => 64 === $sequence ? 'observation-limit' : $class,
					'targetMatches' => $target,
					'locking' => substr( $sql, -11 ) === ' FOR UPDATE',
					'saveStack' => $save,
				)
			);
		} catch ( Throwable $ignored ) {
			$ignored = null; // Diagnostics cannot change the actual request, SQL or original outcome.
		}
		return $sql;
	}
	/**
	 * Read the separate bounded attempt journal, not the operational ledger.
	 *
	 * @return array Closed attempt metadata; never successful-execution proof.
	 * @throws RuntimeException For custody, shape or budget failure.
	 */
	public static function query_snapshot() {
		$d = lstat( self::DIR );
		$p = self::DIR . '/child-query.jsonl';
		$s = lstat( $p );
		if ( ! is_array( $d ) || is_link( self::DIR ) || ! is_dir( self::DIR ) || 0700 !== ( $d['mode'] & 0777 ) || ! is_array( $s ) || is_link( $p ) || ! is_file( $p ) || 0600 !== ( $s['mode'] & 0777 ) || 1 !== $s['nlink'] || $s['uid'] !== $d['uid'] || $s['size'] > 524288 ) {
			throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_CUSTODY' );
		}
		$f = fopen( $p, 'rb' );
		if ( ! $f ) {
			throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_READ' );
		}
		try {
			if ( ! flock( $f, LOCK_SH ) ) {
				throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_LOCK' );
			}
			$a = fstat( $f );
			if ( $a['ino'] !== $s['ino'] || $a['dev'] !== $s['dev'] || 1 !== $a['nlink'] || 0600 !== ( $a['mode'] & 0777 ) || $a['uid'] !== $d['uid'] || $a['size'] > 524288 ) {
				throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_DESCRIPTOR' );
			}
			$raw = stream_get_contents( $f, 524289 );
			$end = fstat( $f );
			if ( ! is_string( $raw ) || strlen( $raw ) > 524288 || strlen( $raw ) !== $a['size'] || $a['size'] !== $end['size'] ) {
				throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_BOUND' );
			}
		} finally {
			flock( $f, LOCK_UN );
			fclose( $f );
		}
		$lines = array_values( array_filter( explode( "\n", $raw ), 'strlen' ) );
		if ( count( $lines ) > 256 ) {
			throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_ROWS' );
		}
		$out = array();
		$sequences = array();
		$keys = array( 'kind', 'locking', 'requestRefSha256', 'saveStack', 'schema', 'sequence', 'sqlClass', 'targetMatches' );
		foreach ( $lines as $line ) {
			$event = json_decode( $line, true );
			if ( ! is_array( $event ) ) {
				throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_JSON' );
			}
			$actual = array_keys( $event );
			sort( $actual, SORT_STRING );
			if ( $actual !== $keys || 1 !== $event['schema'] || 'content-query-attempt' !== $event['kind'] || ! is_string( $event['requestRefSha256'] ) || ! preg_match( '/^[a-f0-9]{64}$/D', $event['requestRefSha256'] ) || ! is_int( $event['sequence'] ) || $event['sequence'] < 1 || $event['sequence'] > 64 || ! in_array( $event['sqlClass'], array( 'parity-meta', 'compat-settings', 'compat-keywords', 'target-post-update', 'transaction-rollback', 'transaction-commit', 'observation-limit' ), true ) || ! is_bool( $event['targetMatches'] ) || ! is_bool( $event['locking'] ) || ! is_bool( $event['saveStack'] ) || $event['sequence'] !== ( $sequences[ $event['requestRefSha256'] ] ?? 0 ) + 1 ) {
				throw new RuntimeException( 'SEOPRESS_QUERY_OBSERVER_SHAPE' );
			}
			$sequences[ $event['requestRefSha256'] ] = $event['sequence'];
			$out[] = $event;
		}
		return $out;
	}
	/**
	 * Read bounded descriptor-bound metadata only.
	 *
	 * @return array
	 * @throws RuntimeException For custody, shape or budget failure.
	 */
	public static function snapshot() {
		$out = array();
		$d   = lstat( self::DIR );
		if ( is_link( self::DIR ) || ! is_dir( self::DIR ) || 0700 !== ( $d['mode'] & 0777 ) ) {
			throw new RuntimeException( 'SEOPRESS_OBSERVER_DIRECTORY' );
		}
		foreach ( array( 'child', 'dashboard' )as$role ) {
			$p = self::DIR . '/' . $role . '.jsonl';
			$s = lstat( $p );
			if ( is_link( $p ) || ! is_file( $p ) || 0600 !== ( $s['mode'] & 0777 ) || 1 !== $s['nlink'] || $s['uid'] !== $d['uid'] || $s['size'] > 524288 ) {
				throw new RuntimeException( 'SEOPRESS_OBSERVER_SNAPSHOT' );
			}
			$f = fopen( $p, 'rb' );
			if ( ! $f ) {
				throw new RuntimeException( 'SEOPRESS_OBSERVER_READ' );
			}
			try {
				if ( ! flock( $f, LOCK_SH ) ) {
					throw new RuntimeException( 'SEOPRESS_OBSERVER_LOCK' );
				}
				$a = fstat( $f );
				if ( $a['ino'] !== $s['ino'] || $a['dev'] !== $s['dev'] || 1 !== $a['nlink'] || 0600 !== ( $a['mode'] & 0777 ) || $a['uid'] !== $d['uid'] || $a['size'] > 524288 ) {
					throw new RuntimeException( 'SEOPRESS_OBSERVER_DESCRIPTOR' );
				}
				$raw   = stream_get_contents( $f, 524289 );
				$final = fstat( $f );
				if ( ! is_string( $raw ) || strlen( $raw ) > 524288 || strlen( $raw ) !== $final['size'] || $final['size'] !== $a['size'] ) {
					throw new RuntimeException( 'SEOPRESS_OBSERVER_READ_BOUND' );
				}
			} finally {
				flock( $f, LOCK_UN );
				fclose( $f );}
			$rows = array_values( array_filter( explode( "\n", $raw ), 'strlen' ) );
			if ( count( $rows ) > 512 ) {
				throw new RuntimeException( 'SEOPRESS_OBSERVER_ROWS' );
			}
			$out[ $role ] = array_map(
				static function ( $l ) {
					$v = json_decode( $l, true );
					if ( ! is_array( $v ) ) {
						throw new RuntimeException( 'SEOPRESS_OBSERVER_JSON' );
					}return $v;
				},
				$rows
			);
		}return $out;
	}
}
// phpcs:disable WordPress.Security.ValidatedSanitizedInput.MissingUnslash, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- The router compares one fixed ASCII host before WordPress APIs exist; no input is forwarded.
if ( getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) === '1' ) {
	// phpcs:ignore WordPress.WP.CapitalPDangit.MisspelledInText -- Exact case-sensitive disposable SQL schema identifier; branding correction would disable the observer.
	if ( defined( 'ABSPATH' ) && defined( 'DB_NAME' ) && DB_NAME === 'wordpress' ) {
		add_filter( 'mainwp_get_post_data_authed', array( 'MRN_Seopress_Operational_Observer', 'sender' ), PHP_INT_MAX - 1, 5 );
		add_action( 'mainwp_fetch_url_authed', array( 'MRN_Seopress_Operational_Observer', 'returned' ), PHP_INT_MAX, 5 );
	// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.MissingUnslash, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Exact ASCII host is compared before WordPress APIs exist; no input is forwarded.
	} elseif ( 'cli-server' === PHP_SAPI && ( $_SERVER['HTTP_HOST'] ?? null ) === 'child.fixture.example.invalid' ) {
		foreach ( array(
			'query'             => array( 'content_query', 1 ),
			'pre_update_option' => array( 'before', 3 ),
			'updated_option'    => array( 'updated', 3 ),
			'added_option'      => array( 'added', 2 ),
			'delete_option'     => array( 'deleting', 1 ),
			'deleted_option'    => array( 'deleted', 1 ),
		)as$hook => $v ) {
			// phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- Documented preinitialized hook form observes only this disposable router request.
			$GLOBALS['wp_filter'][ $hook ][ PHP_INT_MAX ][] = array(
				'function'      => array( 'MRN_Seopress_Operational_Observer', $v[0] ),
				'accepted_args' => $v[1],
			);
		}
	}
}
