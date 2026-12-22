<?php
/**
 * Read an exact, encrypted MainWP B2 recovery chain.
 *
 * @package MRNSiteDeploy
 */

declare(strict_types=1);

namespace MRN\DisposableRecovery;

use MainWP\Dashboard\MainWP_Backup_Archive_Cipher as Cipher;
use MainWP\Dashboard\MainWP_Backup_Encryption as Encryption;
use MainWP\Dashboard\MainWP_Backup_File_Manager as FileManager;
use MainWP\Dashboard\MainWP_Backup_Storage_S3 as Storage;

final class Refusal extends \RuntimeException {}

function require_that( bool $condition, string $code ): void {
	if ( ! $condition ) {
		throw new Refusal( esc_html( $code ) );
	}
}

function sha256( mixed $value ): bool {
	return is_string( $value ) && 1 === preg_match( '/\A[0-9a-f]{64}\z/', $value );
}

function relative_path( string $path ): bool {
	return '' !== $path && ! preg_match( '/[\x00-\x1f\x7f\\\\:]/', $path )
		&& ! array_intersect( array( '', '.', '..' ), explode( '/', $path ) );
}

function decode( string $json ): array {
	$value = json_decode( $json, true, 32, JSON_THROW_ON_ERROR );
	require_that( is_array( $value ), 'invalid_json' );
	return $value;
}

/**
 * Authenticate the complete ordered chain before staging any archive bytes.
 * Reuse the MainWP 6.5.2 bundle, signer and archive cipher implementations.
 */
final class Bundle {
	private const MANIFEST_LIMIT = 16 * 1024 * 1024;
	private const UNIT_LIMIT     = 64 * 1024 * 1024;

	private Storage $storage;
	private string $stage;
	private array $approval;
	private string $passphrase;

	public function __construct( array $approval, array $secrets, string $stage ) {
		$this->approval   = $approval;
		$this->passphrase = $secrets['passphrase'];
		$this->stage      = $stage;

		$endpoint = 'https://s3.' . $approval['region'] . '.backblazeb2.com';
		$bucket   = $approval['bucket'];
		$base     = $endpoint . '/' . $bucket . '/';
		$prefixes = array_column( $approval['chain'], 'prefix' );
		$expiry   = $approval['expires_at'];
		$limit    = self::UNIT_LIMIT + Cipher::OVERHEAD + 1;
		$this->storage = new Storage(
			array(
				'endpoint'   => $endpoint,
				'bucket'     => $bucket,
				'region'     => $approval['region'],
				'path_style' => true,
				'access_key' => $secrets['access_key'],
				'secret_key' => $secrets['secret_key'],
			),
			static function ( string $url, array $args ) use ( $base, $prefixes, $expiry, $limit ) {
				$allowed = false;
				foreach ( $prefixes as $prefix ) {
					if ( str_starts_with( $url, $base . $prefix ) ) {
						$suffix  = substr( $url, strlen( $base . $prefix ) );
						$allowed = 1 === preg_match( '#\A(?:manifest\.json(?:\.hmac)?|chunks/[0-9a-f]{32,64}\.bin|files/[A-Za-z0-9._-]+)\z#', $suffix );
						break;
					}
				}
				require_that( $allowed && 'GET' === $args['method'] && ! empty( $args['stream'] ), 'storage_scope_refused' );
				$args['redirection']         = 0;
				$args['sslverify']           = true;
				$args['timeout']             = 60;
				$args['limit_response_size'] = match ( $suffix ) {
					'manifest.json'      => self::MANIFEST_LIMIT + 1,
					'manifest.json.hmac' => 66,
					default              => $limit,
				};
				require_that( time() < $expiry, 'approval_expired' );
				$response = Storage::default_transport( $url, $args );
				$status   = (int) wp_remote_retrieve_response_code( $response );
				require_that( $status < 300 || $status >= 400, 'storage_redirect_refused' );
				return $response;
			}
		);
	}

	private function read_object( string $key, string $target, int $limit ): string {
		$tmp = $target . '.download';
		try {
			try {
				$this->storage->get_object( $key, $tmp );
			} catch ( Refusal $error ) {
				throw $error;
			} catch ( \Throwable $error ) {
				// Provider exceptions may include request details.
				throw new Refusal( 'storage_read_failed' );
			}
			return $this->read_bounded( $tmp, $limit );
		} finally {
			if ( is_file( $tmp ) ) {
				unlink( $tmp );
			}
		}
	}

	private function read_bounded( string $file, int $limit ): string {
		$value = file_get_contents( $file, false, null, 0, $limit + 1 );
		require_that( is_string( $value ) && strlen( $value ) <= $limit, 'object_size_refused' );
		return $value;
	}

	/** Return the manifests and per-snapshot keys in process memory only. */
	public function authenticate( ?float $deadline ): ?array {
		$parent     = null;
		$chain      = array();
		$keks       = array();
		$encryption = Encryption::instance();

		foreach ( $this->approval['chain'] as $link ) {
			$id     = $link['id'];
			$prefix = $link['prefix'];
			$path   = $this->stage . "/s$id-manifest";
			$cached = is_file( $path ) && is_file( $path . '.hmac' );
			require_that( $cached || null !== $deadline, 'stage_incomplete' );
			if ( ! $cached && microtime( true ) >= $deadline ) {
				return null;
			}
			$bytes  = $cached ? $this->read_bounded( $path, self::MANIFEST_LIMIT ) : $this->read_object( $prefix . 'manifest.json', $path, self::MANIFEST_LIMIT );
			$tag    = $cached ? $this->read_bounded( $path . '.hmac', 65 ) : $this->read_object( $prefix . 'manifest.json.hmac', $path . '.hmac', 65 );
			$record = decode( $bytes );
			$blob   = $record['recovery'] ?? array();
			$meta   = $record['encryption'] ?? array();
			require_that(
				is_array( $blob ) && ( 'pbkdf2-' . Encryption::PBKDF2_ALGO ) === ( $blob['algo'] ?? null )
					&& Encryption::PBKDF2_ITERATIONS === ( $blob['iters'] ?? null )
					&& is_array( $meta ) && 1 === ( $meta['enc'] ?? null )
					&& Encryption::CIPHER_ID === ( $meta['cipher'] ?? null )
					&& Cipher::OVERHEAD === ( $meta['overhead'] ?? null ) && sha256( trim( $tag ) ),
				'unsupported_recovery_metadata'
			);
			try {
				$blob_id = hash( 'sha256', wp_json_encode( $blob, JSON_THROW_ON_ERROR ) );
				$kek     = $keks[ $blob_id ] ??= $encryption->recover_kek( $this->passphrase, $blob );
			} catch ( \Throwable $error ) {
				throw new Refusal( 'recovery_key_rejected' );
			}
			require_that( hash_equals( $encryption->manifest_hmac( $bytes, $kek ), trim( $tag ) ), 'manifest_integrity_failed' );
			require_that(
				$id === ( $record['snapshot_id'] ?? null ) && $this->approval['site_id'] === ( $record['site_id'] ?? null )
					&& array_key_exists( 'parent_id', $record ) && $parent === $record['parent_id']
					&& ( null === $parent ? 'full' : 'incremental' ) === ( $record['type'] ?? null )
					&& canonical_origin( $record['site_url'] ?? '' ) === $this->approval['origin'],
				'manifest_identity_mismatch'
			);
			require_that( 1 === ( $record['format'] ?? null ) && ! isset( $record['backup_format'] ), 'unsupported_backup_layout' );
			try {
				$dek = $encryption->dek_from_meta( $meta, $id, $kek );
			} catch ( \Throwable $error ) {
				throw new Refusal( 'snapshot_key_rejected' );
			}
			$chain[] = array(
				'id'        => $id,
				'prefix'    => $prefix,
				'dek'       => $dek,
				'digest'    => hash( 'sha256', $bytes ),
				'artifacts' => $this->artifacts( $record ),
			);
			if ( ! $cached ) {
				atomic_write( $path, $bytes );
				atomic_write( $path . '.hmac', trim( $tag ) );
			}
			$parent = $id;
		}

		require_that( in_array( 'db', array_column( end( $chain )['artifacts'], 'role' ), true ), 'terminal_database_missing' );
		return $chain;
	}

	private function artifacts( array $record ): array {
		require_that( is_array( $record['artifacts'] ?? null ) && array_is_list( $record['artifacts'] ), 'invalid_artifacts' );
		$seen = array();
		foreach ( $record['artifacts'] as $entry ) {
			$name = $entry['file'] ?? '';
			$role = $entry['role'] ?? '';
			$mode = $entry['mode'] ?? '';
			$size = $entry['size'] ?? null;
			require_that(
				is_string( $name ) && 1 === preg_match( '/\A[A-Za-z0-9][A-Za-z0-9._-]{0,199}\z/', $name ) && ! isset( $seen[ $name ] )
					&& in_array( $role, array( 'full', 'part', 'tombstones', 'db', 'manifest' ), true )
					&& in_array( $mode, array( 'whole', 'chunked' ), true ) && ! isset( $entry['backup_format'] )
					&& is_int( $size ) && $size >= 0 && sha256( $entry['sha256'] ?? null ),
				'invalid_artifact'
			);
			try {
				FileManager::child_artifact_extension( $name, $role );
			} catch ( \Throwable $error ) {
				throw new Refusal( 'unsupported_artifact_extension' );
			}
			$seen[ $name ] = $role;
			if ( 'whole' === $mode ) {
				require_that( $size <= self::UNIT_LIMIT && 'files/' . $name === ( $entry['key'] ?? null ), 'invalid_whole_object' );
				continue;
			}

			require_that( ! empty( $entry['chunks'] ) && is_array( $entry['chunks'] ) && array_is_list( $entry['chunks'] ), 'invalid_chunks' );
			$offset = 0;
			foreach ( $entry['chunks'] as $chunk ) {
				$algorithm = $chunk['algo'] ?? '';
				$length    = $chunk['length'] ?? null;
				$hash      = $chunk['hash'] ?? null;
				require_that(
					in_array( $algorithm, array( 'sha256', 'xxh128' ), true ) && in_array( $algorithm, hash_algos(), true )
						&& is_string( $hash ) && ctype_xdigit( $hash ) && strtolower( $hash ) === $hash && ( 'sha256' === $algorithm ? 64 : 32 ) === strlen( $hash )
						&& $offset === ( $chunk['offset'] ?? null ) && is_int( $length ) && $length > 0
						&& $length <= self::UNIT_LIMIT && $length <= $size - $offset,
					'invalid_chunk'
				);
				$offset += $length;
			}
			require_that( $offset === $size, 'invalid_chunk_coverage' );
		}

		require_that( count( array_filter( $seen, static fn ( string $role ): bool => 'db' === $role ) ) <= 1, 'ambiguous_database' );
		require_that( null !== $record['parent_id'] || (bool) array_intersect( $seen, array( 'full', 'part' ) ), 'base_files_missing' );
		return $record['artifacts'];
	}

	/** Only replay the leaf database. File operations remain in chain order. */
	public function plan( array $chain ): \Generator {
		foreach ( $chain as $link ) {
			foreach ( $link['artifacts'] as $index => $entry ) {
				if ( 'manifest' === $entry['role'] || ( 'db' === $entry['role'] && $this->approval['snapshot_id'] !== $link['id'] ) ) {
					continue;
				}
				$path = $this->stage . '/s' . $link['id'] . '-a' . $index . '-' . $entry['file'];
				yield array( $link, $entry, $path );
			}
		}
	}

	public function stage( array $chain, float $deadline ): bool {
		foreach ( $this->plan( $chain ) as list( $link, $entry, $path ) ) {
			if ( is_file( $path ) ) {
				continue;
			}
			if ( microtime( true ) >= $deadline || ! $this->stage_artifact( $link, $entry, $path, $deadline ) ) {
				return false;
			}
		}
		return true;
	}

	private function stage_artifact( array $link, array $entry, string $path, float $deadline ): bool {
		$partial = $path . '.partial';
		$id      = $link['id'];
		if ( 'whole' === $entry['mode'] ) {
			$bytes = $this->open_unit( $link, $entry['key'], $entry['size'], "snapshot:$id:whole:" . $entry['file'], $path );
			atomic_write( $partial, $bytes );
		} else {
			$stream = fopen( $partial, 'c+b' );
			require_that( false !== $stream, 'staging_write_failed' );
			try {
				$position = (int) fstat( $stream )['size'];
				require_that( $position <= $entry['size'], 'staging_size_mismatch' );
				foreach ( $entry['chunks'] as $chunk ) {
					$end = $chunk['offset'] + $chunk['length'];
					if ( $position >= $end ) {
						continue;
					}
					if ( microtime( true ) >= $deadline ) {
						return false;
					}
					// A previous process may have exited during the last append.
					// Discard only the partial unit and resume at the sealed boundary.
					require_that( ftruncate( $stream, $chunk['offset'] ) && 0 === fseek( $stream, $chunk['offset'] ), 'staging_resume_failed' );
					$hash  = $chunk['hash'];
					$bytes = $this->open_unit( $link, "chunks/$hash.bin", $chunk['length'], "snapshot:$id:chunk:$hash", $path );
					require_that( hash_equals( $hash, hash( $chunk['algo'], $bytes ) ), 'chunk_integrity_failed' );
					require_that( strlen( $bytes ) === fwrite( $stream, $bytes ) && fflush( $stream ), 'staging_write_failed' );
				}
			} finally {
				fclose( $stream );
			}
		}

		self::verify_artifact( $entry, $partial );
		require_that( rename( $partial, $path ), 'staging_promote_failed' );
		return true;
	}

	private function open_unit( array $link, string $key, int $size, string $aad, string $path ): string {
		$expected = $size + Cipher::OVERHEAD;
		$sealed   = $this->read_object( $link['prefix'] . $key, $path, $expected );
		require_that( $expected === strlen( $sealed ), 'sealed_unit_size_mismatch' );
		try {
			$bytes = Cipher::open( $sealed, $link['dek'], $aad );
		} catch ( \Throwable $error ) {
			throw new Refusal( 'sealed_unit_integrity_failed' );
		}
		require_that( $size === strlen( $bytes ), 'plaintext_unit_size_mismatch' );
		return $bytes;
	}

	public static function verify_artifact( array $entry, string $path ): void {
		clearstatcache( true, $path );
		require_that( is_file( $path ), 'stage_incomplete' );
		require_that( $entry['size'] === filesize( $path ) && hash_equals( $entry['sha256'], (string) hash_file( 'sha256', $path ) ), 'artifact_integrity_failed' );
	}
}
