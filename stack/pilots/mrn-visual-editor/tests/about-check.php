<?php
/**
 * Compare the About MRN pilot with its source before team edits. Read only.
 *
 * @package MRNVisualEditor
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}
if ( 'local' !== wp_get_environment_type() || 'visual' !== basename( dirname( ABSPATH ) ) ) {
	WP_CLI::error( 'Expected the visual Local Hub clone.' );
}
$source = get_page_by_path( 'about-mrn', OBJECT, array( 'page' ) );
$drafts = get_posts(
	array(
		'post_type'   => 'page',
		'post_status' => 'draft',
		'meta_key'    => '_mrn_visual_sample',
		'meta_value'  => 'mrn-visual-about-20261229',
		'numberposts' => 2,
	)
);
if ( ! $source || 1 !== count( $drafts ) || ! current_user_can( 'edit_post', $drafts[0]->ID ) ) {
	WP_CLI::error( 'Expected one editable About MRN draft and the source page.' );
}
$draft  = $drafts[0];
// Gutenberg separates blocks with whitespace after a normal save.
$blocks = array_values( array_filter( parse_blocks( $draft->post_content ), static fn( $block ) => null !== $block['blockName'] || '' !== trim( $block['innerHTML'] ) ) );
$names  = array( 'acf/mrn-hero', 'acf/mrn-image', 'acf/mrn-body', 'acf/mrn-split', 'acf/mrn-cards', 'acf/mrn-split', 'acf/mrn-split' );
if ( ! MRN\VisualEditor\is_visual( $draft ) || MRN\VisualEditor\is_visual( $source ) || array_column( $blocks, 'blockName' ) !== $names ) {
	WP_CLI::error( 'Unexpected editor markers or section order.' );
}
$rows = array_merge( get_field( 'page_hero_rows', $source->ID ), get_field( 'page_content_rows', $source->ID ) );
if ( count( $rows ) !== count( $blocks ) ) {
	WP_CLI::error( 'Source section count differs.' );
}
$extract = static function ( $html ) {
	$text = preg_replace( '~<br\s*/?>~i', ' ', $html );
	$text = html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	$tags = new WP_HTML_Tag_Processor( $html );
	$media = array();
	$outer = new WP_HTML_Tag_Processor( $html );
	if ( ! $outer->next_tag() ) {
		WP_CLI::error( 'Missing outer section.' );
	}
	$style = (string) $outer->get_attribute( 'style' );
	preg_match_all( '/--mrn-row-(?:margin|padding)-(?:top|bottom)-(?:desktop|mobile)\s*:[^;]+/', $style, $matches );
	$spacing = $matches[0];
	sort( $spacing );
	if ( 8 !== count( $spacing ) ) {
		WP_CLI::error( 'Missing desktop or mobile spacing values.' );
	}
	// Include the section and nested card backgrounds, not just the outer row.
	preg_match_all( '/--mrn-[a-z-]+-bg:\s*var\(--site-color-[a-z0-9_-]+\)/', $html, $colors );
	while ( $tags->next_tag( 'img' ) ) {
		$media[] = array( $tags->get_attribute( 'src' ), $tags->get_attribute( 'alt' ) );
	}
	return array( trim( preg_replace( '/\s+/u', ' ', $text ) ), $media, $spacing, $colors[0] );
};
$images = 0;
foreach ( $blocks as $i => $block ) {
	$GLOBALS['post'] = $source;
	setup_postdata( $source );
	ob_start();
	if ( 0 === $i ) {
		mrn_base_stack_render_hero_row( $rows[ $i ], $source->ID, 0 );
	} else {
		mrn_base_stack_render_builder_row( $rows[ $i ], $source->ID, $i - 1 );
	}
	$original = $extract( (string) ob_get_clean() );
	$GLOBALS['post'] = $draft;
	setup_postdata( $draft );
	$visual = $extract( render_block( $block ) );
	if ( $original !== $visual || ( '' === $visual[0] && ! $visual[1] ) ) {
		WP_CLI::error( 'Review text, images, spacing or colors in section ' . ( $i + 1 ) . '.' );
	}
	$images += count( $visual[1] );
}
wp_reset_postdata();
if ( 6 !== $images ) {
	WP_CLI::error( 'Expected six images.' );
}
WP_CLI::success( 'Matched background colors, vertical spacing, text and all six images with alt text across seven sections.' );
