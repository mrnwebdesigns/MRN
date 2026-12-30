<?php
/**
 * Curated layout choices reuse the theme's named display styles.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

/** Return a single named design option for each supported section. */
function mrn_visual_looks() {
	return array(
		'hero'  => array( 'intro', __( 'Page introduction', 'mrn-visual-editor' ) ),
		'body'  => array( 'statement', __( 'Large statement', 'mrn-visual-editor' ) ),
		'image' => array( 'framed', __( 'Wide feature image', 'mrn-visual-editor' ) ),
		'cards' => array( 'overlay', __( 'Image cards', 'mrn-visual-editor' ) ),
	);
}

/** Apply only known Stack layout values. Never accept arbitrary classes or CSS. */
function mrn_visual_style_row( $row, $slug ) {
	$look = mrn_visual_looks()[ $slug ] ?? null;
	if ( ! $look || $look[0] !== get_field( 'field_mrn_visual_' . $slug . '_presentation' ) ) {
		return $row;
	}
	$spacing = array(
		'hero'  => array( '0px', 'Medium', 'Extra Large' ),
		'body'  => array( '0px', 'Small', 'Small' ),
		'cards' => array( '0px', 'Large', 'Large' ),
	);
	if ( isset( $spacing[ $slug ] ) ) {
		list( $margin, $top, $bottom ) = $spacing[ $slug ];
		$row['row_spacing_margin_top_preset']     = $margin;
		$row['row_spacing_margin_bottom_preset']  = $margin;
		$row['row_spacing_padding_top_preset']    = $top;
		$row['row_spacing_padding_bottom_preset'] = $bottom;
	}
	$colors = function_exists( 'mrn_site_colors_get_map' ) ? mrn_site_colors_get_map() : array();
	switch ( $slug ) {
		case 'hero':
			$row['display_style']    = 'hero-page';
			$row['section_frame']    = 'container-gutter';
			if ( isset( $colors['hero-white'] ) ) {
				$row['background_color'] = 'hero-white';
			}
			break;
		case 'body':
			$row['display_style'] = 'text-page-intro';
			$row['section_frame'] = 'container-gutter';
			$row['body_frame']    = 'contained';
			$row['section_width'] = 'full-width';
			break;
		case 'image':
			$row['row_spacing_margin_top_preset']    = 'Small';
			$row['row_spacing_margin_bottom_preset'] = 'Small';
			unset( $row['image_media_sizing'] );
			$row['display_style']             = 'image-wide-feature';
			$row['section_frame']             = 'band-container';
			$row['section_width']             = 'full-width';
			$row['image_position']            = 'top';
			$row['image_size']                = 'contained';
			$row['image_alignment']           = 'left';
			$row['image_presentation']        = 'framed-zoom';
			$row['image_zoom_viewport_inset'] = 60;
			break;
		case 'cards':
			$row['display_style']                = 'card-image-cards-tight';
			$row['section_frame']                = 'band';
			$row['card_presentation']            = 'image-overlay';
			$row['card_reveal_content']          = true;
			$row['card_caption_flow_breakpoint'] = '1199';
			$row['card_image_mobile_sizing']     = 'natural';
			$row['card_header_alignment']        = 'center';
			$row['cards_per_row']                = 3;
			$row['card_layout']                  = 'grid';
			if ( isset( $colors['pale-gray'] ) ) {
				$row['background_color'] = 'pale-gray';
			}
			foreach ( $row['card_items'] as $i => $item ) {
				$row['card_items'][ $i ]['card_rows'][0]['display_style'] = 'text-card-item';
				if ( isset( $colors['off-white'] ) ) {
					$row['card_items'][ $i ]['background_color']                 = 'off-white';
					$row['card_items'][ $i ]['card_rows'][0]['background_color'] = 'off-white';
				}
			}
			break;
	}
	return $row;
}

/** Keep whole rich-text values in their original fields, including when changing modes. */
function mrn_visual_copy_fields( $prefix, $name ) {
	return array(
		array(
			'key'           => $prefix . 'format',
			'name'          => 'format',
			'label'         => __( 'Text editing', 'mrn-visual-editor' ),
			'type'          => 'button_group',
			'choices'       => array(
				'rich'  => __( 'Formatted', 'mrn-visual-editor' ),
				'plain' => __( 'Type on page', 'mrn-visual-editor' ),
			),
			'default_value' => 'rich',
			'instructions'  => __( 'Each mode keeps its own text. Switch back to recover the previous version.', 'mrn-visual-editor' ),
		),
		array(
			'key'               => $prefix . 'copy',
			'name'              => 'copy',
			'label'             => __( 'Paragraph', 'mrn-visual-editor' ),
			'type'              => 'textarea',
			'rows'              => 4,
			'conditional_logic' => array( array( array( 'field' => $prefix . 'format', 'operator' => '==', 'value' => 'plain' ) ) ),
		),
		array(
			'key'               => $prefix . $name,
			'name'              => $name,
			'label'             => __( 'Text', 'mrn-visual-editor' ),
			'type'              => 'wysiwyg',
			'toolbar'           => 'basic',
			'media_upload'      => 0,
			'conditional_logic' => array( array( array( 'field' => $prefix . 'format', 'operator' => '!=', 'value' => 'plain' ) ) ),
		),
	);
}

/** ACF can return browser line breaks as markup. Keep only text and line breaks. */
function mrn_visual_plain_lines( $value ) {
	$value = preg_replace( '~<br\s*/?>~i', "\n", (string) $value );
	$text  = sanitize_textarea_field( $value );
	return str_replace( "\n", '<br>', esc_html( $text ) );
}
