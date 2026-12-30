<?php
/**
 * Shared section controls for the visual page editor.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

/**
 * Use the Stack's own Layout controls and the site's configured dimensions.
 *
 * @param string $slug Visual block slug.
 */
function mrn_visual_width_fields( $slug ) {
	if ( ! function_exists( 'mrn_base_stack_get_builder_layout_width_contract_fields' ) ) {
		return array();
	}
	$layout = mrn_visual_editor_layouts()[ 'acf/mrn-' . $slug ];
	$fields = mrn_base_stack_get_builder_layout_width_contract_fields( $layout, 'field_mrn_visual_' . $slug );
	$sizes  = function_exists( 'mrn_site_styles_get_row_width_values' ) ? mrn_site_styles_get_row_width_values() : array();
	foreach ( $fields as &$field ) {
		$choices = $field['choices'];
		foreach ( array( 'content', 'wide' ) as $width ) {
			if ( isset( $choices[ $width ], $sizes[ $width ] ) ) {
				$choices[ $width ] .= ' (' . $sizes[ $width ] . ')';
			}
		}
		$field['ui']               = 0;
		$field['wrapper']['width'] = '100';
		$field['default_value']    = '';
		$field['instructions']     = '';
		if ( 'section_width' === $field['name'] ) {
			$field['label']   = __( 'Section width', 'mrn-visual-editor' );
			$field['choices'] = array(
				''               => __( 'Layout default', 'mrn-visual-editor' ),
				'__site_default' => __( 'Site default', 'mrn-visual-editor' ),
			) + $choices;
		} else {
			$field['label']   = 'cards' === $slug ? __( 'Card grid width', 'mrn-visual-editor' ) : __( 'Inner content width', 'mrn-visual-editor' );
			$field['choices'] = array( '' => __( 'Follow section', 'mrn-visual-editor' ) ) + $choices;
		}
	}
	return $fields;
}

/**
 * Keep the selected design's width until an editor explicitly overrides it.
 *
 * @param array  $row  Stack layout configuration.
 * @param string $slug Visual block slug.
 */
function mrn_visual_apply_width( &$row, $slug ) {
	if ( ! function_exists( 'mrn_base_stack_get_builder_layout_width_contract_field_names' ) || ! function_exists( 'mrn_base_stack_get_section_width_choices' ) ) {
		return array();
	}
	$widths  = array();
	$choices = mrn_base_stack_get_section_width_choices();
	foreach ( mrn_base_stack_get_builder_layout_width_contract_field_names( $row['acf_fc_layout'] ) as $name ) {
		$value = get_field( 'field_mrn_visual_' . $slug . '_' . $name, false, false );
		if ( 'section_width' === $name && '__site_default' === $value ) {
			$value = mrn_base_stack_get_default_row_width();
		}
		if ( is_string( $value ) && isset( $choices[ $value ] ) ) {
			$widths[ $name ] = $value;
			$row[ $name ]    = $value;
		}
	}
	return $widths;
}

/**
 * Reuse the Stack's vertical selectors. Horizontal spacing belongs to the frame.
 *
 * @return array<string,string> Stack field names indexed by CSS property.
 */
function mrn_visual_spacing_sides() {
	$sides = array();
	if ( function_exists( 'mrn_base_stack_get_row_spacing_side_selector_definitions' ) ) {
		foreach ( mrn_base_stack_get_row_spacing_side_selector_definitions() as $side ) {
			if ( in_array( $side['scope'], array( 'margin-top', 'margin-bottom', 'padding-top', 'padding-bottom' ), true ) ) {
				$sides[ $side['scope'] ] = $side['name'];
			}
		}
	}
	return $sides;
}

/**
 * Keep the Stack's stored preset names and give each edge its own reset.
 *
 * @param string $scope Stack spacing property.
 */
function mrn_visual_spacing_choices( $scope ) {
	$choices = mrn_base_stack_get_row_spacing_preset_choices( $scope );
	return array(
		''               => __( 'Layout default', 'mrn-visual-editor' ),
		'__site_default' => __( 'Site default', 'mrn-visual-editor' ),
	) + $choices;
}

/**
 * The shared ACF name filter runs first. Only refine the pilot's own keys.
 *
 * @param array $field ACF select field.
 */
function mrn_visual_prepare_spacing( $field ) {
	$field['choices']    = mrn_visual_spacing_choices( $field['mrn_spacing_scope'] );
	$field['allow_null'] = 0;
	$field['ui']         = 0;
	$value               = $field['value'] ?? '';
	if ( is_string( $value ) && ! isset( $field['choices'][ $value ] ) ) {
		$field['choices'][ $value ] = __( 'Missing preset (layout default)', 'mrn-visual-editor' );
	}
	return $field;
}

/**
 * Build controls from the same scoped presets used by the flexible layouts.
 *
 * @param string $slug Visual block slug.
 */
function mrn_visual_spacing_fields( $slug ) {
	$fields = array();
	if ( ! function_exists( 'mrn_base_stack_get_row_spacing_preset_field' ) || ! function_exists( 'mrn_base_stack_get_row_spacing_preset_choices' ) ) {
		return $fields;
	}
	$labels = array(
		'margin-top'     => __( 'Margin above', 'mrn-visual-editor' ),
		'margin-bottom'  => __( 'Margin below', 'mrn-visual-editor' ),
		'padding-top'    => __( 'Top padding', 'mrn-visual-editor' ),
		'padding-bottom' => __( 'Bottom padding', 'mrn-visual-editor' ),
	);
	foreach ( mrn_visual_spacing_sides() as $scope => $name ) {
		$key                        = 'field_mrn_visual_' . $slug . '_' . $name;
		$field                      = mrn_base_stack_get_row_spacing_preset_field( $key, $name, $labels[ $scope ], $scope, '', '100' );
		$field['wrapper']['class']  = 'mrn-visual-spacing';
		$field['mrn_spacing_scope'] = $scope;
		$fields[]                   = $field;
		add_filter( 'acf/prepare_field/key=' . $key, 'mrn_visual_prepare_spacing' );
	}
	return $fields;
}

/**
 * Resolve overrides before the Stack renders the outer row. The theme owns
 * device values, shell compensation and the layout's inner padding surface.
 *
 * @param array  $row  Configured Stack row.
 * @param string $slug Block slug.
 * @return array<string> Explicit choices, for the child theme's mobile rules.
 */
function mrn_visual_apply_spacing( &$row, $slug ) {
	$custom = array();
	if ( ! function_exists( 'mrn_base_stack_get_row_spacing_preset_choices' ) ) {
		return $custom;
	}
	foreach ( mrn_visual_spacing_sides() as $scope => $name ) {
		$value = get_field( 'field_mrn_visual_' . $slug . '_' . $name, false, false );
		if ( ! is_string( $value ) || '' === $value || ! isset( mrn_visual_spacing_choices( $scope )[ $value ] ) ) {
			continue;
		}
		if ( '__site_default' === $value ) {
			unset( $row[ $name ] );
		} else {
			$row[ $name ] = $value;
		}
		$custom[] = $scope;
	}
	return $custom;
}

/**
 * Use the Stack field and its Site Colors choices in the inspector and renderer.
 * The reusable CTA template calls the same setting bg_color.
 *
 * @param string $slug Visual block slug.
 */
function mrn_visual_background_field( $slug ) {
	if ( ! function_exists( 'mrn_base_stack_get_background_color_field' ) ) {
		return array();
	}
	if ( in_array( $slug, array( 'comparison', 'jump', 'library' ), true ) ) {
		return array();
	}
	$name  = in_array( $slug, array( 'cta', 'basic', 'grid', 'faq' ), true ) ? 'bg_color' : 'background_color';
	$field = mrn_base_stack_get_background_color_field( 'field_mrn_visual_' . $slug . '_' . $name );
	unset( $field['choices'][''] );
	if ( ! $field['choices'] ) {
		return array();
	}
	// Use the full width for names. The selected hex value appears beside the label.
	if ( function_exists( 'mrn_site_colors_get_map' ) ) {
		$palette = mrn_site_colors_get_map();
		foreach ( $field['choices'] as $id => $label ) {
			$field['choices'][ $id ] = $palette[ $id ]['name'] ?? $label;
		}
	}
	$field['name']         = $name;
	$field['label']        = __( 'Background color', 'mrn-visual-editor' );
	$field['choices']      = array( '' => __( 'Layout default', 'mrn-visual-editor' ) ) + $field['choices'];
	$field['ui']           = 0;
	$field['allow_null']   = 0;
	$field['instructions'] = __( 'From Site Colors. Check text contrast in Preview.', 'mrn-visual-editor' );
	$field['wrapper']      = array(
		'width' => '100',
		'class' => 'mrn-visual-background',
	);
	return $field;
}

/**
 * Pass only registered slugs to the native renderer. A removed selection
 * inherits the layout, and missing layout colors inherit the theme.
 *
 * @param array  $row  Stack layout configuration.
 * @param string $slug Block slug.
 */
function mrn_visual_apply_background( &$row, $slug ) {
	$field = mrn_visual_background_field( $slug );
	if ( $field ) {
		$value = get_field( $field['key'], false, false );
		if ( is_string( $value ) && '' !== $value && isset( $field['choices'][ $value ] ) ) {
			$row[ $field['name'] ] = $value;
		}
	}
}

/** Text alignment choices for the field and the outer row. */
function mrn_visual_alignment_choices() {
	return array(
		'left'   => __( 'Left', 'mrn-visual-editor' ),
		'center' => __( 'Center', 'mrn-visual-editor' ),
		'right'  => __( 'Right', 'mrn-visual-editor' ),
	);
}

/**
 * These are ACF block fields, so core revisions and duplication include them.
 *
 * @param string $slug Visual block slug.
 */
function mrn_visual_design_fields( $slug ) {
	$fields     = array_merge( mrn_visual_width_fields( $slug ), mrn_visual_spacing_fields( $slug ) );
	$background = mrn_visual_background_field( $slug );
	if ( $background ) {
		$fields[] = $background;
	}
	$fields[] = array(
		'key'           => 'field_mrn_visual_' . $slug . '_design_align',
		'name'          => 'design_align',
		'label'         => __( 'Text alignment', 'mrn-visual-editor' ),
		'type'          => 'button_group',
		'default_value' => 'auto',
		'choices'       => array( 'auto' => __( 'Auto', 'mrn-visual-editor' ) ) + mrn_visual_alignment_choices(),
		'wrapper'       => array( 'class' => 'mrn-visual-design' ),
	);
	return $fields;
}

/**
 * Restrict overrides to the outer row. Auto keeps the original Stack markup intact.
 *
 * @param string $html Trusted Stack renderer output.
 * @param string $slug Visual block slug.
 * @param array  $spacing Explicit vertical edges.
 * @param array  $widths  Resolved width overrides.
 */
function mrn_visual_design_markup( $html, $slug, $spacing, $widths ) {
	$tags = new WP_HTML_Tag_Processor( $html );
	// Anchors may precede the section in the Stack's markup.
	while ( $tags->next_tag() && $tags->has_class( 'mrn-content-builder__anchor' ) ) {
		continue;
	}
	if ( ! $tags->has_class( 'mrn-hero' ) && ! $tags->has_class( 'mrn-content-builder__row' ) ) {
		return $html;
	}
	if ( isset( $widths['section_width'] ) ) {
		$tags->set_attribute( 'data-mrn-visual-width', $widths['section_width'] );
	}
	if ( isset( $widths['sub_content_width'] ) ) {
		$tags->set_attribute( 'data-mrn-visual-grid-width', $widths['sub_content_width'] );
	}
	if ( $spacing && 'mrnwebdesigns-child' === get_stylesheet() ) {
		$tags->set_attribute( 'data-mrn-visual-spacing', implode( ' ', $spacing ) );
	}
	$align = get_field( 'field_mrn_visual_' . $slug . '_design_align', false, false );
	if ( is_string( $align ) && isset( mrn_visual_alignment_choices()[ $align ] ) ) {
		$tags->set_attribute( 'data-mrn-visual-align', $align );
	}
	return $tags->get_updated_html();
}

/** Enqueue for the inspector, iframe and public visual page only. */
function mrn_visual_design_assets() {
	global $post;
	if ( is_admin() ) {
		if ( ! get_current_screen() || ! get_current_screen()->is_block_editor() || ! MRN\VisualEditor\is_visual( $post ) ) {
			return;
		}
	} elseif ( ! is_page() || ! MRN\VisualEditor\is_visual( get_queried_object_id() ) ) {
		return;
	}
	$root = dirname( __DIR__ );
	wp_enqueue_style(
		'mrn-visual-design',
		plugins_url( 'blocks/design.css', $root . '/mrn-visual-editor.php' ),
		array(),
		(string) filemtime( $root . '/blocks/design.css' )
	);
}
add_action( 'enqueue_block_assets', 'mrn_visual_design_assets', 99 );
add_action( 'enqueue_block_editor_assets', 'mrn_visual_design_assets', 99 );

/** Show the selected Site Color beside the native select in the inspector. */
function mrn_visual_background_swatches() {
	if ( ! wp_style_is( 'mrn-visual-design', 'enqueued' ) || ! function_exists( 'mrn_site_colors_get_all' ) ) {
		return;
	}
	$css = '';
	foreach ( mrn_site_colors_get_all() as $color ) {
		$slug = $color['slug'];
		$hex  = sanitize_hex_color( $color['value'] );
		if ( $hex && preg_match( '/^[a-z0-9_-]+$/D', $slug ) ) {
			$css .= '.mrn-visual-background:has(option[value="' . $slug . '"]:checked){--mrn-swatch:' . $hex . ';--mrn-swatch-label:"' . $hex . '";}';
		}
	}
	if ( $css ) {
		wp_add_inline_style( 'mrn-visual-design', $css );
	}
}
add_action( 'enqueue_block_editor_assets', 'mrn_visual_background_swatches', 100 );
