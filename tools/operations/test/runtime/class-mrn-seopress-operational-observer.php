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

	/** Diagnostic-only packet state; never part of the captured profile. */
	private static $diagnostic_count = 0;
	private static $diagnostic_bytes = 0;
	private static $diagnostic_expected = array();
	private static $diagnostic_map_count = 0;
	private static $diagnostic_maps = array();

	/** Emit only the closed diagnostic frame; logging cannot affect execution. */
	public static function diagnostic_emit( $stage, $flags = array(), $sections = array(), $metadata = array(), $counts = array(), $hashes = array(), $exception = null ) {
		try {
			if ( ! self::owned() || self::$diagnostic_count >= 32 ) {
				return;
			}
			if ( ! self::diagnostic_shape( $stage, $flags, $sections, $metadata, $counts, $hashes ) ) { return; }
			$classes = array( 'Error', 'Exception', 'RuntimeException', 'TypeError', 'ParseError', 'ValueError', 'withheld' );
			$frame = array( 'schema' => 1, 'stage' => $stage, 'flags' => (object) $flags, 'sections' => (object) $sections, 'metadata' => (object) $metadata, 'counts' => (object) $counts, 'hashes' => (object) $hashes, 'exceptionClass' => null === $exception ? null : ( in_array( $exception, $classes, true ) ? $exception : 'withheld' ) );
			$json = json_encode( $frame, JSON_UNESCAPED_SLASHES );
			if ( ! is_string( $json ) || strlen( $json ) > 8192 || self::$diagnostic_bytes + strlen( $json ) > 65536 ) {
				return;
			}
			++self::$diagnostic_count;
			self::$diagnostic_bytes += strlen( $json );
			error_log( 'MRN_SEOPRESS_PROFILE_DIAGNOSTIC ' . $json );
		} catch ( Throwable $ignored ) {
			return;
		}
	}


	/** Refuse unknown or content-bearing diagnostic fields before logging. */
	public static function diagnostic_shape( $stage, $flags, $sections, $metadata, $counts, $hashes ) {
		if ( ! in_array( $stage, array( 'packet', 'parity-pre', 'parity-post', 'parity-extra', 'compat-after', 'compat-branch', 'keyword-actual', 'keyword-expected', 'keyword-extra' ), true ) ) { return false; }
		$allowed_flags = array( 'sourceVerified', 'writerPreserved', 'measuredSuccess', 'measuredHashMatches', 'sectionKeysMatch', 'metadataKeysMatch', 'returnedFalse', 'threw', 'schemaMatches', 'stateMatches', 'unrelatedMatches', 'ownRowsMatch', 'stateAvailable', 'lockedAvailable', 'disabled', 'actualMapValid', 'expectedMapValid', 'keywordMapMatches', 'keywordRowLimit', 'mapValid', 'originalCodeMatches', 'helperSourceMatches' );
		$allowed_sections = array( 'schema', 'wordpress_version', 'php_version', 'php_extensions', 'stylesheet', 'template', 'active_plugins', 'mu_plugins', 'core_php', 'roots', 'render_options', 'target_meta', 'render_dependencies' );
		foreach ( array( 'WPLANG', 'blog_charset', 'blogdescription', 'blogname', 'html_type', 'mainwp_child_changes_logs_enabled', 'mainwp_child_recent_custom_cpt_ids_limit', 'permalink_structure', 'show_on_front', 'seopress_toggle' ) as $option ) { $allowed_sections[] = 'render_options:' . $option; }
		if ( ! is_array( $flags ) || ! is_array( $sections ) || ! is_array( $metadata ) || ! is_array( $counts ) || ! is_array( $hashes ) || count( $metadata ) > 64 ) { return false; }
		foreach ( $flags as $key => $value ) { if ( ! in_array( $key, $allowed_flags, true ) || ! is_bool( $value ) ) { return false; } }
		foreach ( $sections as $key => $value ) { if ( ! in_array( $key, $allowed_sections, true ) || ! is_bool( $value ) ) { return false; } }
		foreach ( $counts as $key => $value ) { if ( ! in_array( $key, array( 'callIndex', 'sourceLine', 'mapRows', 'actualRows', 'metadataKeys', 'sectionCount', 'originalBytes', 'instrumentedBytes' ), true ) || ! is_int( $value ) || $value < 0 || $value > 60000 ) { return false; } }
		foreach ( $hashes as $key => $value ) { if ( ! in_array( $key, array( 'compilerSha256', 'originalPacketSha256', 'instrumentedPacketSha256', 'helperSha256', 'writerSha256', 'mapSha256' ), true ) || ( null !== $value && ( ! is_string( $value ) || ! preg_match( '/^[a-f0-9]{64}$/D', $value ) ) ) ) { return false; } }
		foreach ( $metadata as $key => $values ) {
			if ( ! is_string( $key ) || ! preg_match( '/^[a-f0-9]{64}$/D', $key ) || ! is_array( $values ) ) { return false; }
			$keys = array_keys( $values ); sort( $keys, SORT_STRING );
			if ( array( 'countMatches', 'presentMatch', 'typesMatch', 'valueHashMatches' ) !== $keys ) { return false; }
			foreach ( $values as $value ) { if ( ! is_bool( $value ) ) { return false; } }
		}
		return true;
	}


	/** Read the existing signed capture's hash-only expected projection. */
	public static function diagnostic_expected() {
		$dir = self::DIR;
		$path = $dir . '/profile-expected.json';
		$d = lstat( $dir ); $f = lstat( $path );
		if ( ! is_array( $d ) || ! is_array( $f ) || is_link( $dir ) || is_link( $path ) || ! is_dir( $dir ) || ! is_file( $path ) || 0700 !== ( $d['mode'] & 0777 ) || 0600 !== ( $f['mode'] & 0777 ) || 1 !== $f['nlink'] || $f['uid'] !== $d['uid'] || $f['size'] > 32768 ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_EXPECTED' ); }
		$raw = file_get_contents( $path );
		$v = is_string( $raw ) ? json_decode( $raw, true ) : null;
		if ( ! self::diagnostic_expected_valid( $v ) ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_EXPECTED' ); }
		return $v;
	}

	/** Validate the already-captured parity projection and its frame budget. */
	public static function diagnostic_expected_valid( $v ) {
		if ( ! is_array( $v ) || ( $v['schema'] ?? null ) !== 1 || ( $v['site_id'] ?? null ) !== 1 || ( $v['site_url'] ?? null ) !== 'https://child.fixture.example.invalid' || ( $v['target_id'] ?? null ) !== 5 || ! is_string( $v['parity_sha256'] ?? null ) || ! preg_match( '/^[a-f0-9]{64}$/D', $v['parity_sha256'] ) || ! is_array( $v['sections'] ?? null ) || ! is_array( $v['metadata'] ?? null ) || count( $v['metadata'] ) > 64 ) { return false; }
		$root_keys = array_keys( $v ); sort( $root_keys, SORT_STRING );
		if ( array( 'metadata', 'parity_sha256', 'schema', 'sections', 'site_id', 'site_url', 'target_id' ) !== $root_keys ) { return false; }
		$wanted = array( 'schema', 'wordpress_version', 'php_version', 'php_extensions', 'stylesheet', 'template', 'active_plugins', 'mu_plugins', 'core_php', 'roots', 'render_options', 'target_meta', 'render_dependencies' );
		foreach ( array( 'WPLANG', 'blog_charset', 'blogdescription', 'blogname', 'html_type', 'mainwp_child_changes_logs_enabled', 'mainwp_child_recent_custom_cpt_ids_limit', 'permalink_structure', 'show_on_front', 'seopress_toggle' ) as $key ) { $wanted[] = 'render_options:' . $key; }
		$actual = array_keys( $v['sections'] ); sort( $actual, SORT_STRING ); sort( $wanted, SORT_STRING );
		if ( $actual !== $wanted ) { return false; }
		foreach ( $v['sections'] as $hash ) { if ( ! is_string( $hash ) || ! preg_match( '/^[a-f0-9]{64}$/D', $hash ) ) { return false; } }
		$meta = array();
		foreach ( $v['metadata'] as $key => $value ) {
			if ( ! is_string( $key ) || ! preg_match( '/^[a-f0-9]{64}$/D', $key ) || ! is_array( $value ) || ! is_string( $value['sha256'] ?? null ) || ! preg_match( '/^[a-f0-9]{64}$/D', $value['sha256'] ) || ! is_array( $value['types'] ?? null ) || count( $value['types'] ) > 256 ) { return false; }
			$entry_keys = array_keys( $value ); sort( $entry_keys, SORT_STRING );
			if ( array( 'sha256', 'types' ) !== $entry_keys ) { return false; }
			foreach ( $value['types'] as $type ) { if ( ! is_string( $type ) || ! preg_match( '/^[a-z_]{1,32}$/D', $type ) ) { return false; } }
			$meta[ $key ] = array( 'presentMatch' => false, 'valueHashMatches' => false, 'typesMatch' => false, 'countMatches' => false );
		}
		$sample = array( 'schema' => 1, 'stage' => 'parity-post', 'flags' => (object) array( 'measuredSuccess' => false, 'measuredHashMatches' => false, 'sectionKeysMatch' => false, 'metadataKeysMatch' => false, 'threw' => false ), 'sections' => (object) array_fill_keys( $wanted, false ), 'metadata' => (object) $meta, 'counts' => (object) array( 'callIndex' => 2 ), 'hashes' => (object) array(), 'exceptionClass' => 'RuntimeException' );
		return strlen( json_encode( $sample ) ) <= 8192;
	}

	/** Compact identically to the pinned compiler. */
	private static function diagnostic_compact( $source ) {
		$out = '';
		foreach ( token_get_all( $source ) as $token ) { $out .= is_array( $token ) ? ( in_array( $token[0], array( T_COMMENT, T_DOC_COMMENT, T_WHITESPACE ), true ) ? ' ' : $token[1] ) : $token; }
		return $out;
	}

	/** Replace one attested generated segment; no writer bytes are changed. */
	public static function diagnostic_packet( $code, $expected_code, $helper, $expected ) {
		if ( ! is_string( $code ) || ! is_string( $expected_code ) || ! hash_equals( $expected_code, $code ) || strlen( $code ) > 60000 || ! is_string( $helper ) || hash( 'sha256', $helper ) !== 'f05173692c235ef5543e426c09a5c2c5d9b2c647f113a0079c6834a3745da872' || ! self::diagnostic_expected_valid( $expected ) ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
		$old = '$mrn_content_compat_factory=(static function(){' . substr( self::diagnostic_compact( $helper ), 5 ) . '})();';
		if ( 1 !== substr_count( $code, $old ) ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
		$lines = explode( "
", $helper );
		$false_count = 0;
		foreach ( $lines as $index => &$line ) {
			if ( false !== strpos( $line, 'return false;' ) ) {
				$flags = 'array()';
				if ( 291 === $index + 1 ) { $flags = 'array(\'stateAvailable\'=>is_array($after),\'lockedAvailable\'=>is_array($locked),\'schemaMatches\'=>is_array($after)&&$after[\'proof\'][\'schema_sha256\']===$locked[\'proof\'][\'schema_sha256\'],\'stateMatches\'=>is_array($after)&&$after[\'proof\'][\'state_sha256\']===$locked[\'proof\'][\'state_sha256\'],\'unrelatedMatches\'=>is_array($after)&&$json($after[\'other\'])===$json($locked[\'other\']))'; }
				if ( 294 === $index + 1 ) { $flags = 'array(\'disabled\'=>true,\'ownRowsMatch\'=>$json($after[\'own\'])===$json($locked[\'own\']))'; }
				if ( 311 === $index + 1 ) { $flags = 'array(\'actualMapValid\'=>false!==$actual,\'keywordRowLimit\'=>count($after[\'own\'])<=20,\'expectedMapValid\'=>MRN_Seopress_Operational_Observer::diagnostic_map_valid(2),\'keywordMapMatches\'=>MRN_Seopress_Operational_Observer::diagnostic_maps_match())'; }
				$line = str_replace( 'return false;', 'try{MRN_Seopress_Operational_Observer::diagnostic_branch(' . ( $index + 1 ) . ',' . $flags . ');}catch(Throwable $mrn_profile_diagnostic_ignored){}return false;', $line, $count );
				if ( 1 !== $count ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
				++$false_count;
			}
		}
		unset( $line );
		if ( $false_count !== substr_count( $helper, 'return false;' ) || $false_count < 3 ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
		$instrumented = implode( "
", $lines );
		$from = '$actual = $map( $after[\'own\'] );';
		if ( 1 !== substr_count( $instrumented, $from ) ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
		$instrumented = str_replace( $from, '$map=MRN_Seopress_Operational_Observer::diagnostic_keyword_map($map);' . $from, $instrumented );
		$new = '$mrn_content_measure=MRN_Seopress_Operational_Observer::diagnostic_measure($mrn_content_measure,' . var_export( $expected, true ) . ');$mrn_content_compat_factory=(static function(){' . substr( self::diagnostic_compact( $instrumented ), 5 ) . '})();$mrn_content_compat_factory=MRN_Seopress_Operational_Observer::diagnostic_factory($mrn_content_compat_factory);';
		$out = str_replace( $old, $new, $code, $count );
		if ( 1 !== $count || strlen( $out ) > 60000 || str_replace( $new, $old, $out ) !== $code ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
		self::diagnostic_emit( 'packet', array( 'sourceVerified' => true, 'writerPreserved' => true, 'originalCodeMatches' => true, 'helperSourceMatches' => true ), array(), array(), array( 'originalBytes' => strlen( $code ), 'instrumentedBytes' => strlen( $out ) ), array( 'compilerSha256' => 'adc3bc8dacc2db10764bbc31419986a254c40ae4a74af838277d91cf04397448', 'originalPacketSha256' => hash( 'sha256', $code ), 'instrumentedPacketSha256' => hash( 'sha256', $out ), 'helperSha256' => hash( 'sha256', $helper ), 'writerSha256' => '4336234f588fa7192a46429c775daa75b7b99776f70df1274419b93920cab6b3' ) );
		return $out;
	}

	/** Wrap only the existing after callable returned by the real factory. */
	public static function diagnostic_factory( $factory ) {
		return static function ( ...$args ) use ( $factory ) {
			$value = $factory( ...$args );
			if ( is_array( $value ) && is_callable( $value['after'] ?? null ) ) { $value['after'] = self::diagnostic_after( $value['after'] ); }
			return $value;
		};
	}
	public static function diagnostic_map_valid( $index ) { return is_string( self::$diagnostic_maps[ $index ] ?? null ); }
	public static function diagnostic_maps_match() { return self::diagnostic_map_valid( 1 ) && self::diagnostic_map_valid( 2 ) && self::$diagnostic_maps[1] === self::$diagnostic_maps[2]; }

	/** Decorate only the actual pinned compiler's owned first title apply. */
	public static function diagnostic_sender( $data, $website, $what, $params ) {
		if ( 'code_snippet' !== $what || ! is_array( $params ) || ! is_string( $params['request'] ?? null ) ) { return $data; }
		$frame = null;
		// phpcs:ignore PHPCompatibility.FunctionUse.ArgumentFunctionsReportCurrentValue.NeedsInspection -- The pinned compiler's current server-generated arguments are the exact inputs being attested; original caller values are not assumed.
		foreach ( debug_backtrace( 0, 20 ) as $candidate ) {
			if ( ( $candidate['class'] ?? null ) === 'MRN_MainWP_Content' && ( $candidate['function'] ?? null ) === 'child' ) { $frame = $candidate; break; }
		}
		if ( ! is_array( $frame ) || ! is_array( $frame['args'][1] ?? null ) || ( $frame['args'][1]['mode'] ?? null ) !== 'apply' ) { return $data; }
		$request = $frame['args'][1]; $operation = $frame['args'][2] ?? null;
		$source = WP_PLUGIN_DIR . '/mrn-mainwp-operations-api/includes/class-mrn-mainwp-content.php';
		$writer = WP_PLUGIN_DIR . '/mrn-mainwp-operations-api/child/content-posts.php';
		$helper_file = WP_PLUGIN_DIR . '/mrn-mainwp-operations-api/child/content-seopress-compat.php';
		$packet = json_decode( $params['request'], true );
		if ( ! self::owned() || ! is_object( $website ) || (int) $website->id !== 1 || rtrim( $website->url, '/' ) !== 'https://child.fixture.example.invalid' || ( $request['site_id'] ?? null ) !== 1 || ( $request['site_url'] ?? null ) !== 'https://child.fixture.example.invalid' || ( $request['target']['post_id'] ?? null ) !== 5 || ( $request['target']['field'] ?? null ) !== 'post_title' || ! is_string( $operation ) || ! preg_match( '/^[a-f0-9-]{36}$/D', $operation ) || ! is_file( $source ) || is_link( $source ) || hash_file( 'sha256', $source ) !== 'adc3bc8dacc2db10764bbc31419986a254c40ae4a74af838277d91cf04397448' || ! is_file( $writer ) || is_link( $writer ) || hash_file( 'sha256', $writer ) !== '4336234f588fa7192a46429c775daa75b7b99776f70df1274419b93920cab6b3' || ! is_file( $helper_file ) || is_link( $helper_file ) || ! is_array( $packet ) || ( $packet['protocol_version'] ?? null ) !== 2 || ( $packet['slug'] ?? null ) !== 'mrn_content_ops' || ( $packet['type'] ?? null ) !== 'R' || ! is_string( $packet['code'] ?? null ) || ( $data['request'] ?? null ) !== $params['request'] ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
		$expected = self::diagnostic_expected();
		if ( ( $request['parity_sha256'] ?? null ) !== $expected['parity_sha256'] ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_EXPECTED' ); }
		$parity_method = new ReflectionMethod( 'MRN_MainWP_Content', 'parity_source' );
		$template_method = new ReflectionMethod( 'MRN_MainWP_Content', 'editorial_source' );
		$parity = $parity_method->invoke( null, $website, $request );
		$template = $template_method->invoke( null, $website, $request, $operation );
		if ( ! is_string( $parity ) || ! is_string( $template ) || strpos( $parity, '<?php' ) !== 0 || strpos( $template, '<?php' ) !== 0 ) { throw new RuntimeException( 'SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE' ); }
		$expected_code = '$runner=(static function(){$mrn_content_measure=(static function(){' . substr( $parity, 5 ) . '})();' . substr( $template, 5 ) . '})();echo wp_json_encode($runner(json_decode(' . var_export( wp_json_encode( $request, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS ), true ) . ',true)),JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_LINE_TERMINATORS);';
		$packet['code'] = self::diagnostic_packet( $packet['code'], $expected_code, file_get_contents( $helper_file ), $expected );
		$data['request'] = wp_json_encode( $packet );
		return $data;
	}

	/** Wrap the real measure once and preserve its exact return or throwable. */
	public static function diagnostic_measure( $measure, $expected ) {
		$index = 0;
		return static function ( $post, $options ) use ( $measure, $expected, &$index ) {
			++$index;
			$stage = 1 === $index ? 'parity-pre' : ( 2 === $index ? 'parity-post' : 'parity-extra' );
			try {
				$value = $measure( $post, $options );
			} catch ( Throwable $error ) {
				self::diagnostic_emit( $stage, array( 'threw' => true ), array(), array(), array( 'callIndex' => $index ), array(), get_class( $error ) );
				throw $error;
			}
			try { self::diagnostic_parity( $stage, $value, $expected, $index ); } catch ( Throwable $ignored ) { /* Observation cannot replace the actual return. */ }
			return $value;
		};
	}

	/** Preserve one actual after invocation, including its returned false. */
	public static function diagnostic_after( $after ) {
		return static function ( $locked ) use ( $after ) {
			self::$diagnostic_map_count = 0;
			self::$diagnostic_maps = array();
			try {
				$value = $after( $locked );
			} catch ( Throwable $error ) {
				self::diagnostic_emit( 'compat-after', array( 'threw' => true ), array(), array(), array(), array(), get_class( $error ) );
				throw $error;
			}
			self::diagnostic_emit( 'compat-after', array( 'returnedFalse' => false === $value, 'threw' => false ) );
			return $value;
		};
	}

	/** Observe the existing pure keyword map, never run it twice. */
	public static function diagnostic_keyword_map( $map ) {
		return static function ( $rows ) use ( $map ) {
			++self::$diagnostic_map_count;
			$value = $map( $rows );
			try {
			$valid = is_array( $value );
			$hash = $valid ? hash( 'sha256', json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS ) ) : null;
			self::$diagnostic_maps[ self::$diagnostic_map_count ] = $hash;
			self::diagnostic_emit( 1 === self::$diagnostic_map_count ? 'keyword-actual' : ( 2 === self::$diagnostic_map_count ? 'keyword-expected' : 'keyword-extra' ), array( 'mapValid' => $valid ), array(), array(), array( 'mapRows' => is_array( $rows ) ? count( $rows ) : 0 ), array( 'mapSha256' => $hash ) );
			} catch ( Throwable $ignored ) { /* Observation cannot replace the actual return. */ }
			return $value;
		};
	}

	/** Source-defined false branch marker; no raw local values are returned. */
	public static function diagnostic_branch( $line, $flags = array() ) {
		self::diagnostic_emit( 'compat-branch', $flags, array(), array(), array( 'sourceLine' => $line ) );
	}

	/** Compare only captured section hashes and hashed metadata identities. */
	public static function diagnostic_parity( $stage, $value, $expected, $index ) {
		$canonical = static function ( $item ) use ( &$canonical ) {
			if ( is_array( $item ) ) {
				if ( array_keys( $item ) !== range( 0, count( $item ) - 1 ) ) {
					ksort( $item, SORT_STRING );
				}
				foreach ( $item as &$entry ) {
					$entry = $canonical( $entry );
				}
			}
			return $item;
		};
		$hash = static function ( $item ) use ( $canonical ) {
			return hash( 'sha256', json_encode( $canonical( $item ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS ) );
		};
		$sections = array();
		$metadata = array();
		$manifest = is_array( $value['manifest'] ?? null ) ? $value['manifest'] : array();
		foreach ( array( 'schema', 'wordpress_version', 'php_version', 'php_extensions', 'stylesheet', 'template', 'active_plugins', 'mu_plugins', 'core_php', 'roots', 'render_options', 'target_meta', 'render_dependencies' ) as $name ) {
			$sections[ $name ] = array_key_exists( $name, $manifest ) && isset( $expected['sections'][ $name ] ) && hash_equals( $expected['sections'][ $name ], $hash( $manifest[ $name ] ) );
		}
		$options = array( 'WPLANG', 'blog_charset', 'blogdescription', 'blogname', 'html_type', 'mainwp_child_changes_logs_enabled', 'mainwp_child_recent_custom_cpt_ids_limit', 'permalink_structure', 'show_on_front', 'seopress_toggle' );
		foreach ( $options as $name ) {
			$key = 'render_options:' . $name;
			$matches = array_values( array_filter( $manifest['render_options'] ?? array(), static function ( $item ) use ( $name ) { return ( $item['key'] ?? null ) === $name; } ) );
			$sections[ $key ] = 1 === count( $matches ) && isset( $expected['sections'][ $key ] ) && hash_equals( $expected['sections'][ $key ], $hash( $matches[0] ) );
		}
		$actual_meta = array();
		foreach ( $manifest['target_meta'] ?? array() as $item ) {
			if ( ! is_string( $item['key'] ?? null ) || count( $actual_meta ) >= 64 ) { continue; }
			$key = $hash( $item['key'] );
			$actual_meta[ $key ] = array( 'sha256' => $hash( $item ), 'types' => array_column( $item['values'] ?? array(), 'type' ) );
		}
		foreach ( $expected['metadata'] ?? array() as $key => $item ) {
			if ( ! is_string( $key ) || ! preg_match( '/^[a-f0-9]{64}$/D', $key ) || count( $metadata ) >= 64 ) { continue; }
			$actual = $actual_meta[ $key ] ?? null;
			$metadata[ $key ] = array( 'presentMatch' => null !== $actual, 'valueHashMatches' => null !== $actual && ( $item['sha256'] ?? null ) === $actual['sha256'], 'typesMatch' => null !== $actual && ( $item['types'] ?? null ) === $actual['types'], 'countMatches' => null !== $actual && count( $item['types'] ?? array() ) === count( $actual['types'] ) );
		}
		$keys = array_keys( $manifest ); sort( $keys, SORT_STRING );
		$expected_keys = array( 'schema', 'wordpress_version', 'php_version', 'php_extensions', 'stylesheet', 'template', 'active_plugins', 'mu_plugins', 'core_php', 'roots', 'render_options', 'target_meta', 'render_dependencies' ); sort( $expected_keys, SORT_STRING );
		$a = array_keys( $actual_meta ); $b = array_keys( $expected['metadata'] ?? array() ); sort( $a, SORT_STRING ); sort( $b, SORT_STRING );
		self::diagnostic_emit( $stage, array( 'measuredSuccess' => true === ( $value['success'] ?? null ), 'measuredHashMatches' => is_string( $value['sha256'] ?? null ) && ( $expected['parity_sha256'] ?? null ) === $value['sha256'], 'sectionKeysMatch' => $keys === $expected_keys, 'metadataKeysMatch' => count( $manifest['target_meta'] ?? array() ) === count( $actual_meta ) && $a === $b, 'threw' => false ), $sections, $metadata, array( 'callIndex' => $index ) );
	}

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
		if ( ! in_array( $role, array( 'child', 'dashboard' ), true ) ) {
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
		$data = self::diagnostic_sender( $data, $website, $what, $params );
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
