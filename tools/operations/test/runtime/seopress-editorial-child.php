<?php
/**
 * Initialize only the separately owned supported SEOPress editorial fixture.
 *
 * @package MRN_MainWP_Fixture
 */

if ( getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) !== '1' || ! defined( 'WP_CLI' ) || ! WP_CLI || wp_get_environment_type() !== 'local' || untrailingslashit( home_url() ) !== 'https://child.fixture.example.invalid' || ! defined( 'SEOPRESS_VERSION' ) || SEOPRESS_VERSION !== '10.3' || ! defined( 'SEOPRESS_PRO_VERSION' ) || SEOPRESS_PRO_VERSION !== '10.3' ) {
	throw new RuntimeException( 'Owned genuine SEOPress fixture required.' );
}
if ( ! get_userdata( 1 ) || ! user_can( 1, 'edit_pages' ) ) {
	throw new RuntimeException( 'Actual disposable WordPress administrator required.' ); }
wp_set_current_user( 1 );

if ( file_exists( '/fixture-private/seopress-baseline.json' ) || get_page_by_path( 'seopress-keyword-sentinel', OBJECT, 'page' ) ) {
	throw new RuntimeException( 'Fresh independently named scenario required.' ); }
// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Fixed private fixture identity file, never a remote URL.
$identity = json_decode( file_get_contents( '/fixture-private/child-info.json' ), true );
$target   = get_post( $identity['post_id'] ?? 0 );
if ( ! $target || 'page' !== $target->post_type || 'publish' !== $target->post_status || 'native-child-fixture' !== $target->post_name || '0' !== get_option( 'mainwp_child_changes_logs_enabled' ) ) {
	throw new RuntimeException( 'Existing editorial fixture dataset required.' );
}
$toggle = get_option( 'seopress_toggle' );
if ( ! is_array( $toggle ) || '1' !== ( $toggle['toggle-instant-indexing'] ?? null ) ) {
	throw new RuntimeException( 'Genuine activation state required.' );
}
// This exact public setting is initialized before baseline; the default-on
// scenario is retained independently and remains unsupported for execution.
$toggle['toggle-instant-indexing'] = '0';
update_option( 'seopress_toggle', $toggle );
if ( seopress_get_toggle_option( 'instant-indexing' ) !== '0' ) {
	throw new RuntimeException( 'Public no-external-indexing state did not persist.' );
}
$body = '<p>Independent current editorial fixture verifies careful publishing, meaningful documentation, stable navigation, thoughtful typography, accessible presentation, reliable architecture, predictable maintenance, transparent delivery, practical collaboration, healthy operations, consistent branding, useful resources, readable guidance, accurate instructions, comprehensive examples, trusted ownership, measured quality, disciplined improvement, and deliberate content preservation. Separate keyword records must remain unchanged throughout each approved operation and reversal.</p>';
if ( is_wp_error(
	wp_update_post(
		wp_slash(
			array(
				'ID'           => (int) $target->ID,
				'post_content' => $body,
			)
		),
		true
	)
) ) {
	throw new RuntimeException( 'Meaningful target seed refused.' );
}
$sentinel = wp_insert_post(
	wp_slash(
		array(
			'post_type'    => 'page',
			'post_status'  => 'publish',
			'post_title'   => 'Independent SEOPress keyword sentinel',
			'post_name'    => 'seopress-keyword-sentinel',
			'post_content' => str_replace( 'Independent current editorial fixture', 'Unrelated keyword preservation sentinel', $body ),
		)
	),
	true
);
if ( is_wp_error( $sentinel ) || ! $sentinel ) {
	throw new RuntimeException( 'Non-target keyword sentinel refused.' );
}
$metadata = array(
	'mrn_seo_title'       => 'Retired MRN title remains distinct é雪',
	'mrn_seo_description' => 'Retired MRN description source only',
	'_wds_title'          => 'Retired SmartCrawl DIFFERENT destination',
	'_wds_metadesc'       => 'Retired SmartCrawl description differs from MRN',
);
foreach ( $metadata as $key => $value ) {
	update_post_meta( $target->ID, $key, $value );
	if ( get_post_meta( $target->ID, $key, true ) !== $value ) {
		throw new RuntimeException( 'Exact retired metadata fixture values required.' ); }
}
update_post_meta( $sentinel, 'mrn_seopress_unrelated_sentinel', 'Untouched keyword and metadata sentinel é雪' );
global $wpdb;
$keywords = $wpdb->prefix . 'seopress_significant_keywords';
// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Independent fixture baseline must attest actual vendor rows.
$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM %i ORDER BY id', $keywords ), ARRAY_A );
if ( $wpdb->last_error || ! is_array( $rows ) || count( $rows ) > 50000 ) {
	throw new RuntimeException( 'Actual vendor keyword index unavailable.' );
}
$target_rows    = array_values(
	array_filter(
		$rows,
		static function ( $row ) use ( $target ) {
			return (int) $row['post_id'] === (int) $target->ID;
		}
	)
);
$unrelated_rows = array_values(
	array_filter(
		$rows,
		static function ( $row ) use ( $target ) {
			return (int) $row['post_id'] !== (int) $target->ID;
		}
	)
);
if ( ! $target_rows || ! $unrelated_rows || ! array_filter(
	$unrelated_rows,
	static function ( $row ) use ( $sentinel ) {
		return (int) $row['post_id'] === (int) $sentinel; }
) ) {
	throw new RuntimeException( 'Non-vacuous genuine keyword indexes required.' );
}
$proof         = array(
	'schema'                      => 1,
	'scenario'                    => 'seopress-10.3-no-external-indexing',
	'target_id'                   => (int) $target->ID,
	'unrelated_id'                => (int) $sentinel,
	'target_keyword_rows'         => count( $target_rows ),
	'unrelated_keyword_rows'      => count( $unrelated_rows ),
	'unrelated_keywords_sha256'   => hash( 'sha256', wp_json_encode( $unrelated_rows ) ),
	'retired_metadata_sha256'     => hash( 'sha256', wp_json_encode( $metadata ) ),
	'public_indexing_toggle'      => seopress_get_toggle_option( 'instant-indexing' ),
	'mainwp_logging'              => get_option( 'mainwp_child_changes_logs_enabled' ),
	'production_modified'         => false,
	'default_on_scenario_changed' => false,
);
$baseline_path = '/fixture-private/seopress-baseline.json';
// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents, WordPress.WP.AlternativeFunctions.file_system_operations_chmod -- Fixed owned fixture evidence requires restrictive local custody.
if ( file_exists( $baseline_path ) || file_put_contents( $baseline_path, wp_json_encode( $proof ) ) === false || ! chmod( $baseline_path, 0600 ) ) {
	throw new RuntimeException( 'Private SEOPress baseline custody refused.' );
}
echo wp_json_encode( array( 'seopress_fixture_prebaseline' => $proof ) ) . "\n";
