<?php // phpcs:ignore WordPress.Files.FileName.InvalidClassFileName -- Fixed reviewed fixture staging name.
/**
 * Fixed metadata-only observer for the disposable registration phase.
 *
 * @package MRN_Enhanced_MCP_Fixtures
 */

// phpcs:disable WordPress.WP.CapitalPDangit.MisspelledInText -- Exact case-sensitive fixture schema identities.
// phpcs:disable WordPress.WP.AlternativeFunctions -- Descriptor custody and unchanged preinitialized filters require native bounded I/O.
// phpcs:disable WordPress.Arrays.ArrayDeclarationSpacing.AssociativeArrayFound -- Compact closed metadata maps preserve explicit keys.
// phpcs:disable WordPress.PHP.YodaConditions.NotYoda -- Direct identity comparisons mirror descriptor and source contracts.
// phpcs:disable WordPress.Files.FileName.InvalidClassFileName -- Fixed reviewed fixture staging name; no production plugin autoloader.
/** Observe only fixed source branches during disposable registration. */
final class MRN_Seopress_Registration_Observer {
	const DIRECTORY = '/fixture-control/mrn-seopress-registration';
	const SOURCES   = array(
		'class-mainwp-connect.php'     => array(
			'sha256' => 'b5f011fd4fbf367dda72ad793a8885475551112248b7494d93667a7bba9e8656',
			'lines'  => array(
				130 => 'register-reg-error-1',
				137 => 'register-reg-error-10',
				147 => 'register-reg-error-2',
				154 => 'register-reg-error-3',
				156 => 'register-reg-error-4',
				162 => 'register-reg-error-5',
				167 => 'register-reg-error-6',
				172 => 'register-reconnect-failed',
				174 => 'register-reg-error-7',
				176 => 'register-reg-error-7',
				184 => 'register-reg-error-8',
				187 => 'register-reg-error-9',
				190 => 'register-reg-error-8',
				349 => 'register-reg-error-10',
			),
		),
		'class-mainwp-helper.php'      => array(
			'sha256' => '721bf8ff12a105ba13a3891a1d2984d58a9aaecd520f8088e242db808d1af026',
			'lines'  => array( 461 => 'backup-directory-create-refusal', 465 => 'directory-create-refusal' ),
		),
		'class-mainwp-child.php'       => array(
			'sha256' => '0553f470e345b30e27f8cb43f24cd04fa7182bde0e2755102eb973db86f1b4e7',
			'lines'  => array( 568 => 'dispatcher-exception-escape' ),
		),
		'class-mainwp-child-stats.php' => array(
			'sha256' => '2b7fc08e68ce2c5d748db8093f554e9473a397b3d0d1d7d98462940012ace671',
			'lines'  => array( 109 => 'stats-existing-link' ),
		),
	);

	/**
	 * Need.
	 *
	 * @throws RuntimeException Fixed refusal without private data.
	 *
	 * @param mixed $value Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function need( $value ) {
		if ( ! $value ) {
			throw new RuntimeException( 'SEOPRESS_REGISTRATION_OBSERVER_REFUSED' );
		}
	}

	/**
	 * Fixture fixed fixture state.
	 *
	 * @return mixed Fixed fixture result.
	 */
	private static function fixture() {
		return getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) === '1' && function_exists( 'wp_get_environment_type' ) && wp_get_environment_type() === 'local';
	}

	/**
	 * Child fixed fixture state.
	 *
	 * @return mixed Fixed fixture result.
	 */
	private static function child() {
		return self::fixture() && defined( 'DB_NAME' ) && DB_NAME === 'wordpress_child' && defined( 'WP_HOME' ) && WP_HOME === 'https://child.fixture.example.invalid' && ( $_SERVER['REQUEST_METHOD'] ?? null ) === 'POST' && in_array( $_POST['function'] ?? null, array( 'register', 'stats' ), true ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput, WordPress.Security.NonceVerification -- Raw values only reject unless exact fixed fixture literals; observes without authorizing requests.
	}

	/**
	 * Reader fixed fixture state.
	 *
	 * @return mixed Fixed fixture result.
	 */
	private static function reader() {
		return self::fixture() && defined( 'DB_NAME' ) && DB_NAME === 'wordpress' && defined( 'WP_HOME' ) && WP_HOME === 'https://wpcontrol.mrndev.io' && defined( 'WP_CLI' ) && WP_CLI === true;
	}

	/**
	 * Record valid.
	 *
	 * @param mixed $record Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function record_valid( $record ) {
		if ( ! is_array( $record ) || count( $record ) !== 3 || array_diff( array_keys( $record ), array( 'event', 'sourceSha256', 'sourceLine' ) ) || ! is_string( $record['event'] ?? null ) || ! is_string( $record['sourceSha256'] ?? null ) || ! is_int( $record['sourceLine'] ?? null ) ) {
			return false;
		}
		foreach ( self::SOURCES as $source ) {
			if ( $source['sha256'] === $record['sourceSha256'] && ( $source['lines'][ $record['sourceLine'] ] ?? null ) === $record['event'] ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Stat.
	 *
	 * @param mixed $path Fixed observer input.
	 * @param mixed $phase Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function stat( $path, $phase = false ) {
		clearstatcache( true, $path );
		$s = @lstat( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Fixed refusal replaces native path/error text; descriptor/hash checks remain mandatory.
		self::need( is_array( $s ) && ( $s['mode'] & 0170000 ) === 0100000 && ( $s['mode'] & 0777 ) === 0600 && $s['nlink'] === 1 && $s['uid'] === posix_geteuid() && $s['size'] >= 0 && $s['size'] <= ( $phase ? 16 : 16384 ) && ! is_link( $path ) );
		return $s;
	}

	/**
	 * Directory fixed fixture state.
	 *
	 * @return mixed Fixed fixture result.
	 */
	private static function directory() {
		self::need( function_exists( 'posix_geteuid' ) );
		clearstatcache( true, self::DIRECTORY );
		$d = @lstat( self::DIRECTORY ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Fixed refusal replaces native path/error text; descriptor/hash checks remain mandatory.
		self::need( is_array( $d ) && ( $d['mode'] & 0170000 ) === 0040000 && ( $d['mode'] & 0777 ) === 0700 && $d['uid'] === posix_geteuid() && ! is_link( self::DIRECTORY ) && realpath( self::DIRECTORY ) === self::DIRECTORY );
	}

	/**
	 * Same.
	 *
	 * @param mixed $before Fixed observer input.
	 * @param mixed $after Fixed observer input.
	 * @param mixed $changed Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function same( $before, $after, $changed = false ) {
		self::need( is_array( $before ) && is_array( $after ) );
		$keys = array( 'dev', 'ino', 'mode', 'nlink', 'uid', 'gid' );
		if ( ! $changed ) {
			$keys = array_merge( $keys, array( 'size', 'mtime', 'ctime' ) );
		}
		foreach ( $keys as $key ) {
			self::need( $before[ $key ] === $after[ $key ] );
		}
	}

	/**
	 * Open.
	 *
	 * @param mixed $name Fixed observer input.
	 * @param mixed $lock Fixed observer input.
	 * @param mixed $callback Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function open( $name, $lock, $callback ) {
		self::directory();
		self::need( in_array( $name, array( 'phase', 'journal.jsonl' ), true ) );
		$path   = self::DIRECTORY . '/' . $name;
		$before = self::stat( $path, $name === 'phase' );
		$f      = @fopen( $path, 'r+b' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Fixed refusal replaces native path/error text; descriptor/hash checks remain mandatory.
		self::need( is_resource( $f ) );
		try {
			self::need( flock( $f, $lock ) );
			self::same( $before, fstat( $f ) );
			self::same( $before, self::stat( $path, $name === 'phase' ) );
			$raw = stream_get_contents( $f, $before['size'] + 1 );
			self::need( is_string( $raw ) && strlen( $raw ) === $before['size'] );
			self::same( $before, fstat( $f ) );
			self::same( $before, self::stat( $path, $name === 'phase' ) );
			$result = $callback( $f, $raw );
			self::same( $before, fstat( $f ), true );
			self::same( fstat( $f ), self::stat( $path, $name === 'phase' ) );
			return $result;
		} finally {
			flock( $f, LOCK_UN );
			fclose( $f );
		}
	}

	/**
	 * Phase.
	 *
	 * @param mixed $raw Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function phase( $raw ) {
		self::need( in_array( $raw, array( "registration\n", "closed\n" ), true ) );
		return trim( $raw );
	}

	/**
	 * Events.
	 *
	 * @param mixed $raw Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function events( $raw ) {
		self::need( strlen( $raw ) <= 16384 && ( $raw === '' || substr( $raw, -1 ) === "\n" ) );
		$lines = $raw === '' ? array() : explode( "\n", substr( $raw, 0, -1 ) );
		self::need( count( $lines ) <= 32 );
		$events = array();
		foreach ( $lines as $line ) {
			self::need( strlen( $line ) <= 512 );
			$record = json_decode( $line, true, 4 );
			self::need( self::record_valid( $record ) );
			$events[] = $record;
		}
		return $events;
	}

	/**
	 * Append.
	 *
	 * @param mixed $record Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	private static function append( $record ) {
		self::need( self::record_valid( $record ) );
		return self::open(
			'phase',
			LOCK_SH,
			static function ( $phase, $raw ) use ( $record ) {
				unset( $phase );
				if ( self::phase( $raw ) !== 'registration' ) {
					return false;
				}
				return self::open(
					'journal.jsonl',
					LOCK_EX,
					static function ( $journal, $data ) use ( $record ) {
						$events = self::events( $data );
						self::need( count( $events ) < 32 );
						$line = json_encode( $record, JSON_UNESCAPED_SLASHES ) . "\n";
						self::need( strlen( $line ) <= 512 && strlen( $data ) + strlen( $line ) <= 16384 && fseek( $journal, 0, SEEK_END ) === 0 && fwrite( $journal, $line ) === strlen( $line ) && fflush( $journal ) );
						return true;
					}
				);
			}
		);
	}

	/**
	 * Observe.
	 *
	 * @param mixed $translation Fixed observer input.
	 * @param mixed $text Fixed observer input.
	 * @param mixed $domain Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	public static function observe( $translation, $text, $domain ) {
		unset( $text );
		try {
			if ( ! self::child() || $domain !== 'mainwp-child' || ! defined( 'WP_PLUGIN_DIR' ) ) {
				return $translation;
			}
			foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 20 ) as $frame ) { // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace -- Exact argument-free caller/source attribution, never logged.
				if ( ( $frame['function'] ?? null ) !== 'esc_html__' || ! is_string( $frame['file'] ?? null ) || ! is_int( $frame['line'] ?? null ) ) {
					continue;
				}
				foreach ( self::SOURCES as $name => $source ) {
					$path = WP_PLUGIN_DIR . '/mainwp-child/class/' . $name;
					if ( $frame['file'] !== $path || ! isset( $source['lines'][ $frame['line'] ] ) || ! is_file( $path ) || is_link( $path ) || filesize( $path ) > 1048576 || @hash_file( 'sha256', $path ) !== $source['sha256'] ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Fixed refusal replaces native path/error text; descriptor/hash checks remain mandatory.
						continue;
					}
					self::append( array( 'event' => $source['lines'][ $frame['line'] ], 'sourceSha256' => $source['sha256'], 'sourceLine' => $frame['line'] ) );
					return $translation;
				}
			}
		} catch ( Throwable $ignored ) {
			unset( $ignored );
		}
		return $translation;
	}

	/**
	 * Observe escaped.
	 *
	 * @param mixed $safe_text Fixed observer input.
	 * @param mixed $text Fixed observer input.
	 * @return mixed Fixed metadata or unchanged filter input.
	 */
	public static function observe_escaped( $safe_text, $text ) {
		unset( $text );
		try {
			if ( ! self::child() || ! defined( 'WP_PLUGIN_DIR' ) ) {
				return $safe_text;
			}
			$source = self::SOURCES['class-mainwp-child.php'];
			$path   = WP_PLUGIN_DIR . '/mainwp-child/class/class-mainwp-child.php';
			foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 20 ) as $frame ) { // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace -- Exact argument-free caller/source attribution, never logged.
				if ( ( $frame['function'] ?? null ) !== 'esc_html' || ( $frame['file'] ?? null ) !== $path || ( $frame['line'] ?? null ) !== 568 || ! is_file( $path ) || is_link( $path ) || filesize( $path ) > 1048576 || @hash_file( 'sha256', $path ) !== $source['sha256'] ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- Fixed refusal replaces native path/error text; descriptor/hash checks remain mandatory.
					continue;
				}
				self::append( array( 'event' => 'dispatcher-exception-escape', 'sourceSha256' => $source['sha256'], 'sourceLine' => 568 ) );
				return $safe_text;
			}
		} catch ( Throwable $ignored ) {
			unset( $ignored );
		}
		return $safe_text;
	}

	/** Return validated fixed metadata only, never journal text or request data. */
	public static function snapshot() {
		self::need( self::reader() );
		return self::open(
			'phase',
			LOCK_SH,
			static function ( $phase, $raw ) {
				unset( $phase );
				$state = self::phase( $raw );
				return self::open(
					'journal.jsonl',
					LOCK_SH,
					static function ( $journal, $data ) use ( $state ) {
						unset( $journal );
						$events = self::events( $data );
						return array( 'schema' => 1, 'phase' => $state, 'events' => $events, 'eventCount' => count( $events ) );
					}
				);
			}
		);
	}

	/**
	 * Read fixed fixture state.
	 *
	 * @return mixed Fixed fixture result.
	 */
	public static function read() {
		return self::snapshot();
	}

	/** Close only after successful original registration, preserving prior evidence. */
	public static function close() {
		self::need( self::reader() );
		self::open(
			'phase',
			LOCK_EX,
			static function ( $phase, $raw ) {
				self::phase( $raw );
				self::open(
					'journal.jsonl',
					LOCK_SH,
					static function ( $journal, $data ) {
						unset( $journal );
						$events = self::events( $data );
						$probe  = array_filter(
							$events,
							static function ( $event ) {
								return $event === array( 'event' => 'register-reg-error-3', 'sourceSha256' => self::SOURCES['class-mainwp-connect.php']['sha256'], 'sourceLine' => 154 );
							}
						);
						self::need( count( $probe ) >= 1 );
					}
				);
				self::need( rewind( $phase ) && fwrite( $phase, "closed\n" ) === 7 && ftruncate( $phase, 7 ) && fflush( $phase ) );
			}
		);
		return self::snapshot();
	}
}

// WordPress converts this documented preinitialized hook without replacing it.
if ( getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) === '1' && PHP_SAPI === 'cli-server' && ( $_SERVER['HTTP_HOST'] ?? null ) === 'child.fixture.example.invalid' && ( $_SERVER['REQUEST_METHOD'] ?? null ) === 'POST' ) { // phpcs:ignore WordPress.Security.ValidatedSanitizedInput, WordPress.Security.NonceVerification -- Raw values only reject unless exact fixed fixture literals; observes without authorizing requests.
	$GLOBALS['wp_filter']['esc_html'][ PHP_INT_MAX ][] = array( // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- Documented preinitialized hook API before WordPress bootstrap.
		'function'      => array( 'MRN_Seopress_Registration_Observer', 'observe_escaped' ),
		'accepted_args' => 2,
	);
	$GLOBALS['wp_filter']['gettext'][ PHP_INT_MAX ][]  = array( // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- Documented preinitialized hook API before WordPress bootstrap.
		'function'      => array( 'MRN_Seopress_Registration_Observer', 'observe' ),
		'accepted_args' => 3,
	);
}
