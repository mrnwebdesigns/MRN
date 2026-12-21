<?php
/**
 * Observe an independently enrolled Dashboard DB checkpoint over HTTPS.
 *
 * @package MRN_Updraft_Backup_Policy
 */

defined( 'ABSPATH' ) || exit;

/**
 * Provide the optional read-only verifier selected in protected Child config.
 *
 * @param array $query Exact inspection packet from guarded maintenance.
 * @return array Exact snapshot evidence, or an empty array on refusal.
 */
function mrn_updraft_mainwp_observe_maintenance_checkpoint( array $query ): array {
	$enrollment = defined( 'MRN_MAINWP_GUARDED_MAINTENANCE_CHILD' ) ? MRN_MAINWP_GUARDED_MAINTENANCE_CHILD : null;
	$credential = defined( 'MRN_MAINWP_GUARDED_MAINTENANCE_OBSERVER_CREDENTIALS' ) ? MRN_MAINWP_GUARDED_MAINTENANCE_OBSERVER_CREDENTIALS : null;
	$fields     = array( 'action', 'site_id', 'origin', 'deployment_id', 'challenge', 'purpose', 'plan_sha256', 'snapshot_id' );

	if ( ! is_array( $enrollment ) || __FUNCTION__ !== ( $enrollment['verifier'] ?? null ) ||
		false !== ( $enrollment['hummingbird'] ?? null ) || true !== ( $enrollment['recovery_qualified'] ?? null ) ||
		count( $query ) !== count( $fields ) || array_diff( array_keys( $query ), $fields ) ||
		'inspect' !== $query['action'] || 'maintenance' !== $query['purpose'] ||
		! is_int( $query['site_id'] ) || $query['site_id'] < 1 || $query['site_id'] !== ( $enrollment['site_id'] ?? null ) ||
		! is_string( $query['origin'] ) || 1 !== preg_match( '#^https://[a-z0-9.-]+$#D', $query['origin'] ) ||
		1 === preg_match( '/hummingbird/i', $query['origin'] ) || $query['origin'] !== ( $enrollment['origin'] ?? null ) ||
		$query['origin'] !== untrailingslashit( home_url( '/' ) ) ||
		! is_string( $query['deployment_id'] ) || 1 !== preg_match( '/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D', $query['deployment_id'] ) ||
		! is_string( $query['challenge'] ) || 1 !== preg_match( '/^[a-f0-9]{32}$/D', $query['challenge'] ) ||
		! is_string( $query['plan_sha256'] ) || 1 !== preg_match( '/^[a-f0-9]{64}$/D', $query['plan_sha256'] ) ||
		! is_int( $query['snapshot_id'] ) || $query['snapshot_id'] < 1 ) {
		return array();
	}

	if ( ! is_array( $credential ) || 2 !== count( $credential ) ||
		! is_string( $credential['username'] ?? null ) || 1 !== preg_match( '/^[A-Za-z0-9_.@-]{1,100}$/D', $credential['username'] ) ||
		! is_string( $credential['application_password'] ?? null ) ) {
		return array();
	}

	$password = str_replace( ' ', '', $credential['application_password'] );
	$body     = wp_json_encode( $query );
	if ( 1 !== preg_match( '/^[A-Za-z0-9]{24}$/D', $password ) || ! is_string( $body ) ) {
		return array();
	}

	try {
		$response = wp_safe_remote_post(
			'https://wpcontrol.mrndev.io/wp-json/mrn-mainwp/v1/maintenance-checkpoint-inspect',
			array(
				'headers'             => array(
					// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- Standard Application Password Basic authentication sent only to the fixed TLS endpoint.
					'Authorization' => 'Basic ' . base64_encode( $credential['username'] . ':' . $password ),
					'Content-Type'  => 'application/json',
					'Accept'        => 'application/json',
					'Cache-Control' => 'no-store',
				),
				'body'                => $body,
				'timeout'             => 8,
				'redirection'         => 0,
				'sslverify'           => true,
				'limit_response_size' => 4096,
			)
		);
	} catch ( Throwable $error ) {
		unset( $error );
		return array();
	}

	if ( is_wp_error( $response ) || 200 !== wp_remote_retrieve_response_code( $response ) ) {
		return array();
	}

	$type  = wp_remote_retrieve_header( $response, 'content-type' );
	$cache = wp_remote_retrieve_header( $response, 'cache-control' );
	$data  = wp_remote_retrieve_body( $response );
	if ( ! is_string( $cache ) || 1 !== preg_match( '/(?:^|,)\s*no-store\s*(?:,|$)/i', $cache ) || ! is_string( $type ) || 1 !== preg_match( '/^application\/json(?:\s*;|$)/i', $type ) ||
		! is_string( $data ) || strlen( $data ) > 4096 ) {
		return array();
	}

	$observed = json_decode( $data, true, 8 );
	$now      = time();
	unset( $query['action'] );
	$expected = $query + array( 'status' => 'complete' );
	if ( ! is_array( $observed ) || count( $observed ) !== count( $expected ) + 2 ||
		! is_int( $observed['issued_at'] ?? null ) || $observed['issued_at'] < 1 || $observed['issued_at'] > $now ||
		! is_int( $observed['expires_at'] ?? null ) || $observed['expires_at'] - $observed['issued_at'] !== 900 ||
		$observed['expires_at'] <= $now ) {
		return array();
	}
	foreach ( $expected as $field => $value ) {
		if ( ( $observed[ $field ] ?? null ) !== $value ) {
			return array();
		}
	}

	return $observed;
}
