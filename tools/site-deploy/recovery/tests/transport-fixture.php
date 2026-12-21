<?php
/**
 * Substitute a read-only local object store at the WP HTTP boundary.
 * Install only into the isolated disposable test runtime.
 *
 * @package MRNSiteDeploy
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	return;
}

add_filter(
	'pre_http_request',
	static function ( $pre, array $args, string $url ) {
		$fixture = '/fixture/recovery-fixture';
		if ( ! preg_match( '#\Ahttps://s3\.us-west-004\.backblazeb2\.com/disposable-recovery-fixture/(85-disposable/[0-9]+/(?:manifest\.json(?:\.hmac)?|files/[A-Za-z0-9._-]+|chunks/[a-f0-9]{64}\.bin))\z#', $url, $matched )
			|| 'GET' !== $args['method'] || 0 !== $args['redirection'] || ! $args['sslverify'] || ! $args['stream']
			|| empty( $args['headers']['Authorization'] ) ) {
			return new WP_Error( 'fixture_unexpected_request' );
		}
		$key  = $matched[1];
		$path = "$fixture/objects/$key";
		file_put_contents( "$fixture/requests.log", "$key\n", FILE_APPEND );
		if ( str_contains( $key, '/chunks/' ) && is_file( "$fixture/delay" ) ) {
			usleep( 1150000 );
		}
		if ( is_file( "$fixture/redirect" ) ) {
			return array( 'response' => array( 'code' => 302 ), 'headers' => array( 'location' => 'https://unapproved.example/' ) );
		}
		if ( ! is_file( $path ) ) {
			return new WP_Error( 'fixture_object_missing' );
		}
		copy( $path, $args['filename'] );
		return array( 'response' => array( 'code' => 200 ), 'headers' => array(), 'body' => '' );
	},
	10,
	3
);

// Simulate loss of the CLI process only after MariaDB and the extracted tree exist.
add_filter(
	'query',
	static function ( string $query ): string {
		if ( is_file( '/fixture/recovery-fixture/kill-verify' ) && str_starts_with( $query, 'SELECT option_name, option_value FROM ' . chr( 96 ) . 'mainwp_tr_' ) ) {
			posix_kill( getmypid(), SIGKILL );
		}
		return $query;
	}
);
