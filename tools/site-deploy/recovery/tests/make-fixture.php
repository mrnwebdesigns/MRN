<?php
/**
 * Create a synthetic full plus two incremental encrypted B2-formatted bundles.
 * Run through WP-CLI inside the offline disposable recovery fixture.
 *
 * @package MRNSiteDeploy
 */

use MainWP\Dashboard\MainWP_Backup_Archive_Cipher as Cipher;
use MainWP\Dashboard\MainWP_Backup_Encryption as Encryption;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI || 'local' !== wp_get_environment_type()
	|| home_url() !== 'https://127.0.0.1:18081' || MRN_DISPOSABLE_RECOVERY_ROOT !== '/fixture/recovery' ) {
	exit( 1 );
}
umask( 0077 );
$fixture = '/fixture/recovery-fixture';
$secrets = array(
	'access_key' => 'fixture-access-' . bin2hex( random_bytes( 8 ) ),
	'secret_key' => 'fixture-secret-' . bin2hex( random_bytes( 8 ) ),
	'passphrase' => 'fixture-passphrase-' . bin2hex( random_bytes( 16 ) ),
);
$origin      = 'https://recovery-source.example';
$site        = 85;
$ids         = array( 482, 486, 785 );
$bucket      = 'disposable-recovery-fixture';
$encryption  = Encryption::instance();
delete_option( Encryption::RECOVERY_OPTION );
$recovery    = $encryption->set_recovery_passphrase( $secrets['passphrase'] );
$kek         = $encryption->load_kek();
$chain       = array();
$parent      = null;

function fixture_zip( array $files ): string {
	$path = tempnam( '/fixture/recovery-fixture', 'zip-' );
	$zip  = new ZipArchive();
	if ( true !== $zip->open( $path, ZipArchive::OVERWRITE ) ) {
		throw new RuntimeException( 'Fixture ZIP failed' );
	}
	foreach ( $files as $name => $bytes ) {
		$zip->addFromString( $name, $bytes );
	}
	$zip->close();
	$result = file_get_contents( $path );
	unlink( $path );
	return $result;
}

function fixture_db( string $origin, int $id ): string {
	$sql = "DROP TABLE IF EXISTS \x60wp_options\x60;\n"
		. "CREATE TABLE \x60wp_options\x60 (option_id bigint(20) NOT NULL, option_name varchar(191) NOT NULL, option_value longtext NOT NULL, PRIMARY KEY (option_id));\n"
		. "INSERT INTO \x60wp_options\x60 VALUES (1,'home','$origin'),(2,'siteurl','$origin'),(3,'fixture_snapshot','$id');\n";
	return fixture_zip( array( 'database.sql' => $sql ) );
}

foreach ( $ids as $id ) {
	$prefix = "$site-disposable/$id/";
	$chain[] = array( 'id' => $id, 'prefix' => $prefix );
	$dir     = "$fixture/objects/$prefix";
	mkdir( $dir . 'files', 0700, true );
	mkdir( $dir . 'chunks', 0700, true );

	$dek  = $encryption->generate_dek();
	$meta = array(
		'enc' => 1, 'cipher' => Encryption::CIPHER_ID, 'overhead' => Cipher::OVERHEAD,
		'wrapped_dek' => $encryption->wrap_dek( $dek, $id, $kek ),
		'kek_version_id' => $encryption->kek_version_id( $kek ),
	);
	$updates = match ( $id ) {
		482 => array( 'wp-content/changed.txt' => 'base', 'wp-content/removed.txt' => 'remove me', 'wp-content/retained.txt' => 'retained' ),
		486 => array( 'wp-content/changed.txt' => 'first', 'wp-content/recreated.txt' => 'first' ),
		785 => array( 'wp-content/changed.txt' => 'leaf', 'wp-content/recreated.txt' => 'recreated' ),
	};
	$entries = array(
		array( 'part.zip', 'part', fixture_zip( $updates ), true ),
		// An incorrect choice of an older database will also fail the origin check.
		array( 'dump.sql.zip', 'db', fixture_db( 785 === $id ? $origin : 'https://older-backup.example', $id ), false ),
	);
	if ( 486 === $id ) {
		$entries[] = array( 'tombstones.list', 'tombstones', "wp-content/removed.txt\n", false );
	}

	$artifacts = array();
	foreach ( $entries as list( $file, $role, $bytes, $chunked ) ) {
		$record = array( 'file' => $file, 'role' => $role, 'mode' => $chunked ? 'chunked' : 'whole', 'size' => strlen( $bytes ), 'sha256' => hash( 'sha256', $bytes ) );
		if ( $chunked ) {
			$offset = 0;
			foreach ( str_split( $bytes, 160 ) as $chunk ) {
				$hash = hash( 'sha256', $chunk );
				$record['chunks'][] = array( 'hash' => $hash, 'algo' => 'sha256', 'offset' => $offset, 'length' => strlen( $chunk ) );
				$offset += strlen( $chunk );
				file_put_contents( $dir . "chunks/$hash.bin", Cipher::seal( $chunk, $dek, "snapshot:$id:chunk:$hash" ) );
			}
		} else {
			$record['key'] = 'files/' . $file;
			file_put_contents( $dir . $record['key'], Cipher::seal( $bytes, $dek, "snapshot:$id:whole:$file" ) );
		}
		$artifacts[] = $record;
	}
	$manifest = wp_json_encode(
		array(
			'format' => 1, 'snapshot_id' => $id, 'site_id' => $site, 'site_url' => "$origin/", 'parent_id' => $parent,
			'type' => null === $parent ? 'full' : 'incremental',
			'encryption' => $meta, 'recovery' => $recovery, 'artifacts' => $artifacts,
		)
	);
	file_put_contents( $dir . 'manifest.json', $manifest );
	file_put_contents( $dir . 'manifest.json.hmac', $encryption->manifest_hmac( $manifest, $kek ) );
	$parent = $id;
}

$approval = array(
	'origin' => $origin, 'site_id' => $site, 'snapshot_id' => end( $ids ), 'chain' => $chain,
	'region' => 'us-west-004', 'bucket' => $bucket, 'expires_at' => time() + DAY_IN_SECONDS,
	'table_prefix' => 'wp_', 'hummingbird' => false,
	'files' => array(
		'wp-content/changed.txt'   => hash( 'sha256', 'leaf' ),
		'wp-content/removed.txt'   => null,
		'wp-content/retained.txt'  => hash( 'sha256', 'retained' ),
		'wp-content/recreated.txt' => hash( 'sha256', 'recreated' ),
	),
);
file_put_contents( '/fixture/recovery/demo-job/approval.json', wp_json_encode( $approval ) );
file_put_contents( "$fixture/protected-input.json", wp_json_encode( $secrets ) );
