<?php
/**
 * Read-only check immediately after seeding, before an editor customizes the draft.
 * wp --user=<editor> eval-file tests/migration-check.php
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}
if ( 'local' !== wp_get_environment_type() || 'visual' !== basename( dirname( ABSPATH ) ) ) {
	WP_CLI::error( 'Expected the visual Local Hub clone.' );
}

$pages = get_posts(
	array(
		'post_type'   => 'page',
		'post_status' => array_values( get_post_stati() ),
		'numberposts' => 2,
		'meta_key'    => '_mrn_visual_sample',
		'meta_value'  => 'mrn-visual-sample-20261229',
	)
);
if ( 1 !== count( $pages ) || 'draft' !== $pages[0]->post_status || ! current_user_can( 'edit_post', $pages[0]->ID ) ) {
	WP_CLI::error( 'Expected one editable sample draft.' );
}
$sample = $pages[0];
if ( '1' !== get_post_meta( $sample->ID, '_mrn_visual_editor', true )
	|| get_post_meta( $sample->ID, 'page_content_rows', true )
	|| get_post_meta( $sample->ID, 'page_hero_rows', true ) ) {
	WP_CLI::error( 'Sample must use only the visual builder.' );
}
$blocks = parse_blocks( $sample->post_content );
if ( array( 'acf/mrn-hero', 'acf/mrn-body', 'acf/mrn-image', 'acf/mrn-cards', 'acf/mrn-cta' ) !== array_column( $blocks, 'blockName' ) ) {
	WP_CLI::error( 'Expected all five sample blocks in order.' );
}

$normalize = static function ( $text ) {
	$text = html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	return trim( preg_replace( '/\s+/u', ' ', $text ) );
};
$GLOBALS['post'] = $sample;
setup_postdata( $sample );
foreach ( $blocks as $block ) {
	$name = $block['blockName'];
	$data = $block['attrs']['data'];
	$html = render_block( $block );
	$text = $normalize( $html );
	if ( empty( $data['heading'] ) || ! str_contains( $text, $normalize( $data['heading'] ) ) ) {
		WP_CLI::error( "$name did not render its saved heading." );
	}
	if ( 'acf/mrn-image' === $name && ! str_contains( $html, '<img' ) ) {
		WP_CLI::error( 'Image did not render.' );
	}
	if ( in_array( $name, array( 'acf/mrn-hero', 'acf/mrn-cta' ), true ) && ! str_contains( $text, $normalize( $data['link']['title'] ) ) ) {
		WP_CLI::error( "$name did not render the saved button label." );
	}
	if ( 'acf/mrn-cards' === $name ) {
		for ( $i = 0; $i < 3; $i++ ) {
			$title = $data[ "card_items_{$i}_title" ] ?? '';
			if ( ! $title || ! str_contains( $text, $normalize( $title ) ) ) {
				WP_CLI::error( "Card $i did not render the saved title." );
			}
		}
	}
	WP_CLI::log( "Rendered $name" );
}
wp_reset_postdata();
WP_CLI::success( 'Verified one isolated draft and five rendered sample blocks.' );
