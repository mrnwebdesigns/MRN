<?php
/**
 * Two-column editor profiles using the Stack's nested row renderer.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

/** Register only the content and presentation controls the two profiles consume. */
function mrn_visual_split_fields() {
	$prefix = 'field_mrn_visual_split_';
	$rich   = array(
		'type'         => 'wysiwyg',
		'toolbar'      => 'basic',
		'media_upload' => 0,
	);
	$show   = static function ( $profile ) use ( $prefix ) {
		return array(
			array(
				array(
					'field'    => $prefix . 'profile',
					'operator' => '==',
					'value'    => $profile,
				),
			),
		);
	};
	return array(
		array(
			'key'           => $prefix . 'profile',
			'name'          => 'profile',
			'label'         => __( 'Layout', 'mrn-visual-editor' ),
			'type'          => 'radio',
			'default_value' => 'image-copy',
			'choices'       => array(
				'image-copy' => __( 'Image and text', 'mrn-visual-editor' ),
				'statement'  => __( 'Text and list', 'mrn-visual-editor' ),
			),
		),
		array(
			'key'   => $prefix . 'reverse',
			'name'  => 'reverse',
			'label' => __( 'Reverse columns', 'mrn-visual-editor' ),
			'type'  => 'true_false',
			'ui'    => 1,
		),
		array(
			'key'   => $prefix . 'heading',
			'name'  => 'heading',
			'label' => __( 'Heading', 'mrn-visual-editor' ),
			'type'  => 'text',
		),
		array(
			'key'   => $prefix . 'content',
			'name'  => 'content',
			'label' => __( 'Text', 'mrn-visual-editor' ),
		) + $rich,
		array(
			'key'               => $prefix . 'list',
			'name'              => 'list',
			'label'             => __( 'List', 'mrn-visual-editor' ),
			'conditional_logic' => $show( 'statement' ),
		) + $rich,
		array(
			'key'               => $prefix . 'image',
			'name'              => 'image',
			'label'             => __( 'Image', 'mrn-visual-editor' ),
			'type'              => 'image',
			'return_format'     => 'id',
			'preview_size'      => 'medium',
			'conditional_logic' => $show( 'image-copy' ),
		),
	);
}

/** The outer frame owns the spacing. Keep both nested rows flush. */
function mrn_visual_split_row() {
	$prefix    = 'field_mrn_visual_split_';
	$statement = 'statement' === get_field( $prefix . 'profile' );
	$space     = $statement ? 'Medium' : 'Large';
	$flush     = array();
	foreach ( array( 'top', 'right', 'bottom', 'left' ) as $side ) {
		$flush[ "row_spacing_margin_{$side}_preset" ]  = '0px';
		$flush[ "row_spacing_padding_{$side}_preset" ] = '0px';
	}

	$copy = static function ( $field ) use ( $prefix ) {
		$value = get_field( $prefix . $field, false, false );
		return is_string( $value ) ? wp_kses_post( $value ) : '';
	};
	$text = array(
		'acf_fc_layout' => 'body_text',
		'body_frame'    => 'contained',
		'heading_tag'   => 'h2',
		'heading'       => sanitize_text_field( get_field( $prefix . 'heading' ) ),
		'body_text'     => $copy( 'content' ),
		'display_style' => $statement ? 'text-column-heading' : 'text-section-intro',
	) + mrn_visual_optional_text( 'split' ) + $flush;

	if ( $statement ) {
		$other = array(
			'acf_fc_layout'           => 'body_text',
			'body_frame'              => 'contained',
			'body_text'               => $copy( 'list' ),
			'display_style'           => 'text-feature-list',
			'list_columns'            => '1',
			'list_columns_mobile'     => '1',
			'list_flow'               => 'columns',
			'list_markers'            => 'plain',
			'list_alignment'          => 'start',
			'list_link_trailing_icon' => 'arrow',
		) + $flush;
	} else {
		$other = array(
			'acf_fc_layout'      => 'image_content',
			'image'              => absint( get_field( $prefix . 'image' ) ),
			'image_frame'        => 'contained',
			'image_size'         => 'contained',
			'image_position'     => 'top',
			'image_alignment'    => 'center',
			'image_media_sizing' => 'natural',
			'image_presentation' => 'scroll-drift',
			'display_style'      => 'image-column',
		) + $flush;
	}

	return array(
		'acf_fc_layout'                     => 'two_column_split',
		'display_style'                     => $statement ? 'split-statement' : 'split-image-copy',
		'section_frame'                     => 'container-gutter',
		'section_width'                     => 'full-width',
		'split_frame'                       => 'bounded',
		'split_stack_breakpoint'            => '767',
		'column_ratio'                      => '50-50',
		'column_alignment'                  => 'start',
		'column_rows_mode'                  => 'stack',
		'split_column_order'                => get_field( $prefix . 'reverse' ) ? 'reverse' : '',
		'row_spacing_margin_top_preset'     => '0px',
		'row_spacing_margin_bottom_preset'  => '0px',
		'row_spacing_padding_top_preset'    => $space,
		'row_spacing_padding_bottom_preset' => $space,
		'left_column_rows'                  => array( $statement ? $text : $other ),
		'right_column_rows'                 => array( $statement ? $other : $text ),
	);
}

/**
 * Address text by its column, including when one side is empty or reversed.
 *
 * @param string $html Escaped Stack markup.
 */
function mrn_visual_split_preview( $html ) {
	$statement = 'statement' === get_field( 'field_mrn_visual_split_profile' );
	$missing   = array(
		'heading' => __( 'Add heading', 'mrn-visual-editor' ),
		'content' => __( 'Add text', 'mrn-visual-editor' ),
	);
	if ( $statement ) {
		$missing['list'] = __( 'Add list', 'mrn-visual-editor' );
	} else {
		$missing['image'] = __( 'Choose image', 'mrn-visual-editor' );
	}
	$tags   = new WP_HTML_Tag_Processor( $html );
	$column = '';
	while ( $tags->next_tag() ) {
		if ( 'content' === $column ) {
			mrn_visual_optional_inline( $tags );
		}
		if ( $tags->has_class( 'mrn-two-column-split__column--left' ) ) {
			$column = $statement ? 'content' : 'image';
		} elseif ( $tags->has_class( 'mrn-two-column-split__column--right' ) ) {
			$column = $statement ? 'list' : 'content';
		} elseif ( 'content' === $column && isset( $missing['heading'] ) && $tags->has_class( 'mrn-ui__heading' ) ) {
			mrn_visual_apply_attrs( $tags, acf_inline_text_editing_attrs( 'heading' ) );
			unset( $missing['heading'] );
		} elseif ( isset( $missing[ $column ] ) && $tags->has_class( 'image' === $column ? 'mrn-image-content-row__media' : 'mrn-ui__text' ) ) {
			if ( 'image' !== $column ) {
				mrn_visual_apply_attrs( $tags, acf_inline_toolbar_editing_attrs( array( $column ) ) );
			}
			unset( $missing[ $column ] );
		}
	}
	return $tags->get_updated_html() . mrn_visual_section_actions( $missing );
}
