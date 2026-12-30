<?php
/**
 * Visual sections use ACF block data, never the page's flexible content meta.
 *
 * @package MRN_Visual_Editor
 */

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/presentations.php';
require_once __DIR__ . '/split.php';
require_once __DIR__ . '/design.php';
require_once __DIR__ . '/quick.php';
require_once __DIR__ . '/sources.php';
require_once __DIR__ . '/catalog.php';
require_once __DIR__ . '/logos.php';
require_once __DIR__ . '/layout-assets.php';

/**
 * Map the curated block library to existing Stack row layouts.
 *
 * @return array<string,string>
 */
function mrn_visual_editor_layouts() {
	return array(
		'acf/mrn-hero'  => 'basic_block',
		'acf/mrn-body'  => 'body_text',
		'acf/mrn-image' => 'image_content',
		'acf/mrn-cards' => 'card',
		'acf/mrn-cta'   => 'cta',
		'acf/mrn-split' => 'two_column_split',
	) + mrn_visual_catalog_layouts();
}

/** @return string[] Block names for the inserter allowlist. */
function mrn_visual_editor_block_names() {
	return array_keys( mrn_visual_editor_layouts() );
}

/**
 * Give each block its own field keys, even where row field names are shared.
 *
 * @param string $slug Block directory name.
 * @return array<int,array<string,mixed>>
 */
function mrn_visual_editor_fields( $slug ) {
	if ( isset( mrn_visual_catalog_layouts()[ 'acf/mrn-' . $slug ] ) ) {
		return mrn_visual_catalog_fields( $slug );
	}
	if ( 'split' === $slug ) {
		return mrn_visual_split_fields();
	}
	$prefix   = 'field_mrn_visual_' . $slug . '_';
	$fields   = array();
	$fields[] = array(
		'key'      => $prefix . 'heading',
		'name'     => 'heading',
		'label'    => __( 'Heading', 'mrn-visual-editor' ),
		'type'     => 'text',
		'required' => 'hero' === $slug,
	);

	if ( 'body' === $slug ) {
		$fields[0]['type'] = 'textarea';
		$fields[0]['rows'] = 3;
	}
	$look = mrn_visual_looks()[ $slug ] ?? null;
	if ( $look ) {
		$fields[] = array(
			'key'           => $prefix . 'presentation',
			'name'          => 'presentation',
			'label'         => __( 'Section design', 'mrn-visual-editor' ),
			'type'          => 'select',
			'default_value' => 'standard',
			'choices'       => array(
				'standard' => __( 'Standard', 'mrn-visual-editor' ),
				$look[0]   => $look[1],
			),
		);
	}
	if ( 'cards' === $slug ) {
		$fields[] = array(
			'key'          => $prefix . 'card_items',
			'name'         => 'card_items',
			'label'        => __( 'Cards', 'mrn-visual-editor' ),
			'type'         => 'repeater',
			'layout'       => 'block',
			'collapsed'    => $prefix . 'title',
			'button_label' => __( 'Add card', 'mrn-visual-editor' ),
			'sub_fields'   => array(
				array(
					'key'               => $prefix . 'image',
					'name'              => 'image',
					'label'             => __( 'Card image', 'mrn-visual-editor' ),
					'type'              => 'image',
					'return_format'     => 'id',
					'preview_size'      => 'medium',
					'conditional_logic' => array(
						array(
							array(
								'field'    => $prefix . 'presentation',
								'operator' => '==',
								'value'    => 'overlay',
							),
						),
					),
				),
				array(
					'key'      => $prefix . 'title',
					'name'     => 'title',
					'label'    => __( 'Card title', 'mrn-visual-editor' ),
					'type'     => 'text',
					'required' => 1,
				),
				array(
					'key'   => $prefix . 'description',
					'name'  => 'description',
					'label' => __( 'Description', 'mrn-visual-editor' ),
					'type'  => 'textarea',
					'rows'  => 3,
				),
			),
		);
		return $fields;
	}

	$copy   = 'body' === $slug ? 'body_text' : 'content';
	$fields = array_merge( $fields, mrn_visual_copy_fields( $prefix, $copy ) );

	if ( in_array( $slug, array( 'hero', 'image' ), true ) ) {
		$fields[] = array(
			'key'           => $prefix . 'image',
			'name'          => 'image',
			'label'         => __( 'Image', 'mrn-visual-editor' ),
			'type'          => 'image',
			'return_format' => 'id',
			'preview_size'  => 'medium',
		);
	}
	if ( in_array( $slug, array( 'hero', 'cta' ), true ) ) {
		$fields[] = array(
			'key'           => $prefix . 'link',
			'name'          => 'link',
			'label'         => __( 'Button', 'mrn-visual-editor' ),
			'type'          => 'link',
			'return_format' => 'array',
		);
	}
	return $fields;
}

/**
 * Keep less common text out of the way until the editor needs it.
 *
 * @param string $slug Visual block slug.
 */
function mrn_visual_optional_fields( $slug ) {
	if ( in_array( $slug, array( 'comparison', 'jump', 'library' ), true ) ) {
		return array();
	}
	$prefix = 'field_mrn_visual_' . $slug . '_';
	return array(
		array(
			'key'          => $prefix . 'optional_text',
			'name'         => '',
			'type'         => 'accordion',
			'label'        => __( 'Label and subheading', 'mrn-visual-editor' ),
			'open'         => 0,
			'multi_expand' => 1,
		),
		array(
			'key'   => $prefix . 'label',
			'name'  => 'label',
			'type'  => 'text',
			'label' => __( 'Label above heading', 'mrn-visual-editor' ),
		),
		array(
			'key'   => $prefix . 'subheading',
			'name'  => 'subheading',
			'type'  => 'text',
			'label' => __( 'Subheading', 'mrn-visual-editor' ),
		),
		array(
			'key'      => $prefix . 'optional_text_end',
			'name'     => '',
			'label'    => '',
			'type'     => 'accordion',
			'endpoint' => 1,
		),
	);
}

/**
 * Add optional text to the same row as the heading.
 *
 * @param string $slug Visual block slug.
 */
function mrn_visual_optional_text( $slug ) {
	$text = array();
	foreach ( array( 'label', 'subheading' ) as $name ) {
		$value = get_field( 'field_mrn_visual_' . $slug . '_' . $name, false, false );
		$value = is_string( $value ) ? sanitize_text_field( $value ) : '';
		if ( '' !== $value ) {
			$text[ $name ] = $value;
		}
	}
	return $text;
}

/**
 * Only the Stack's rendered text elements become editable. Empty optional
 * fields have no placeholder or extra add buttons in the canvas.
 *
 * @param WP_HTML_Tag_Processor $tags Current Stack preview element.
 */
function mrn_visual_optional_inline( $tags ) {
	if ( $tags->has_class( 'mrn-ui__label' ) || $tags->has_class( 'mrn-hero__label' ) ) {
		mrn_visual_apply_attrs( $tags, acf_inline_text_editing_attrs( 'label' ) );
	} elseif ( $tags->has_class( 'mrn-ui__sub' ) || $tags->has_class( 'mrn-hero__subheading' ) ) {
		mrn_visual_apply_attrs( $tags, acf_inline_text_editing_attrs( 'subheading' ) );
	}
}

/**
 * ACF moves the same form between the inspector, inline editor and dialog.
 * Mark content only on our own fields so the inspector can keep its design
 * controls without maintaining a second set of field keys or values.
 */
function mrn_visual_inspector_fields( $slug ) {
	$fields   = array_merge( mrn_visual_editor_fields( $slug ), mrn_visual_optional_fields( $slug ) );
	$settings = array(
		'presentation',
		'format',
		'profile',
		'reverse',
		'anchor',
		'image_placement',
		'columns',
		'equal_height',
		'per_page',
		'show_arrows',
		'show_pagination',
		'tab_position',
		'tab_style',
		'divider_position',
		'video_display_mode',
		'logos_presentation',
		'display_mode',
		'show_dividers',
		'showcase_presentation',
		'start_open',
		'faq_exclusive',
		'list_style',
		'form_layout',
	);
	foreach ( $fields as &$field ) {
		if ( ! in_array( $field['name'], $settings, true ) ) {
			$field['wrapper']['class'] = trim( ( $field['wrapper']['class'] ?? '' ) . ' mrn-visual-authoring' );
		}
	}
	unset( $field );
	return array_merge( $fields, mrn_visual_design_fields( $slug ) );
}

add_filter(
	'acf/blocks/default_expanded_editor_button_text',
	static function ( $text, $block ) {
		return isset( mrn_visual_editor_layouts()[ $block['name'] ?? '' ] ) ? __( 'Edit content', 'mrn-visual-editor' ) : $text;
	},
	10,
	2
);

/** Register after ACF has installed its block metadata filters. */
function mrn_visual_editor_register_blocks() {
	if ( ! function_exists( 'acf_add_local_field_group' ) || ! function_exists( 'acf_inline_text_editing_attrs' ) || ! function_exists( 'acf_inline_toolbar_editing_attrs' ) ) {
		return;
	}

	foreach ( mrn_visual_editor_block_names() as $name ) {
		$slug  = substr( $name, strlen( 'acf/mrn-' ) );
		$block = register_block_type( dirname( __DIR__ ) . '/blocks/' . $slug );
		if ( ! $block ) {
			continue;
		}
		acf_add_local_field_group(
			array(
				'key'      => 'group_mrn_visual_' . $slug,
				'title'    => $block->title,
				'fields'   => mrn_visual_inspector_fields( $slug ),
				'location' => array(
					array(
						array(
							'param'    => 'block',
							'operator' => '==',
							'value'    => $name,
						),
					),
				),
			)
		);
	}
}
add_action( 'init', 'mrn_visual_editor_register_blocks', 20 );

/**
 * Read only known keys from the current block. The Stack applies the_content
 * itself, so get raw WYSIWYG values to avoid formatting or running shortcodes twice.
 *
 * @param string $slug Block directory name.
 * @param string $layout Stack layout.
 * @return array<string,mixed>
 */
function mrn_visual_editor_row( $slug, $layout ) {
	if ( 'split' === $slug ) {
		return mrn_visual_split_row();
	}
	$prefix = 'field_mrn_visual_' . $slug . '_';
	$row    = array(
		'acf_fc_layout' => $layout,
		'heading'       => 'body' === $slug ? mrn_visual_plain_lines( get_field( $prefix . 'heading', false, false ) ) : sanitize_text_field( get_field( $prefix . 'heading' ) ),
	);
	if ( 'hero' === $slug ) {
		$row['hero_heading_mode'] = 'custom_title';
	}
	if ( 'image' === $slug ) {
		$row['image_frame']        = 'contained';
		$row['image_media_sizing'] = 'natural';
	}
	if ( 'cards' === $slug ) {
		$row['card_frame']              = 'contained';
		$row['card_inner_gutter']       = '20px';
		$row['card_content_width']      = '1200px';
		$row['card_grid_column_gap']    = '32px';
		$row['card_grid_row_gap']       = '24px';
		$row['card_header_space_after'] = '24px';
		$row['card_items']              = array();
		foreach ( (array) get_field( $prefix . 'card_items' ) as $card ) {
			if ( ! is_array( $card ) ) {
				continue;
			}
			$row['card_items'][] = array(
				'image'     => absint( $card['image'] ?? 0 ),
				'card_rows' => array(
					array(
						'acf_fc_layout' => 'body_text',
						'body_frame'    => 'contained',
						'heading_tag'   => 'h3',
						'heading'       => sanitize_text_field( $card['title'] ?? '' ),
						'body_text'     => esc_html( sanitize_textarea_field( $card['description'] ?? '' ) ),
					),
				),
			);
		}
		if ( 'overlay' === get_field( $prefix . 'presentation' ) ) {
			$row = array_intersect_key( $row, array_flip( array( 'acf_fc_layout', 'heading', 'card_frame', 'card_items' ) ) );
		}
		return mrn_visual_style_row( $row, $slug );
	}

	$copy = 'body' === $slug ? 'body_text' : 'content';
	if ( 'plain' === get_field( $prefix . 'format' ) ) {
		$text         = mrn_visual_plain_lines( get_field( $prefix . 'copy', false, false ) );
		$row[ $copy ] = '' === $text ? '' : '<p>' . $text . '</p>';
	} else {
		$text         = get_field( $prefix . $copy, false, false );
		$row[ $copy ] = is_string( $text ) ? wp_kses_post( $text ) : '';
	}
	if ( in_array( $slug, array( 'hero', 'image' ), true ) ) {
		$row['image'] = absint( get_field( $prefix . 'image' ) );
	}
	if ( in_array( $slug, array( 'hero', 'cta' ), true ) ) {
		$link = get_field( $prefix . 'link' );
		if ( is_array( $link ) && ! empty( $link['url'] ) ) {
			$row['primary_link'] = array(
				'link'       => array(
					'url'    => esc_url_raw( $link['url'] ),
					'title'  => sanitize_text_field( $link['title'] ?? '' ),
					'target' => '_blank' === ( $link['target'] ?? '' ) ? '_blank' : '',
				),
				'link_style' => 'button',
			);
		}
	}
	return mrn_visual_style_row( $row, $slug );
}

/** Apply only the attributes generated by ACF's inline helpers. */
function mrn_visual_apply_attrs( WP_HTML_Tag_Processor $tags, $attrs ) {
	$source = new WP_HTML_Tag_Processor( '<div ' . $attrs . '>' );
	if ( $source->next_tag() ) {
		foreach ( (array) $source->get_attribute_names_with_prefix( '' ) as $attr ) {
			$tags->set_attribute( $attr, $source->get_attribute( $attr ) );
		}
	}
}

/**
 * Attach ACF controls to the real, already escaped theme preview. Restrict each
 * selector to its first occurrence so nested card titles stay in the repeater.
 *
 * @param string $html Rendered preview.
 * @param string $slug Block directory name.
 * @return string
 */
function mrn_visual_editor_preview( $html, $slug ) {
	if ( ! function_exists( 'acf_inline_text_editing_attrs' ) || ! function_exists( 'acf_inline_toolbar_editing_attrs' ) ) {
		return $html;
	}

	if ( 'split' === $slug ) {
		return mrn_visual_split_preview( $html );
	}
	$plain   = 'cards' !== $slug && 'plain' === get_field( 'field_mrn_visual_' . $slug . '_format' );
	$hero    = 'hero' === $slug;
	$targets = array(
		'heading' => $hero ? 'mrn-hero__page-title' : 'mrn-ui__heading',
	);
	if ( 'cards' !== $slug ) {
		$targets[ $plain ? 'copy' : ( 'body' === $slug ? 'body_text' : 'content' ) ] = $hero ? 'mrn-hero__text' : 'mrn-ui__text';
	}
	if ( $hero || 'image' === $slug ) {
		$targets['image'] = $hero ? 'mrn-hero__media' : 'mrn-image-content-row__media';
	}
	if ( $hero || 'cta' === $slug ) {
		$targets['link'] = $hero ? 'mrn-hero__link' : 'mrn-ui__link';
	}

	$tags = new WP_HTML_Tag_Processor( $html );
	while ( $tags->next_tag() ) {
		if ( $tags->has_class( 'mrn-card-row__item' ) ) {
			break;
		}
		mrn_visual_optional_inline( $tags );
		foreach ( $targets as $field => $class ) {
			if ( ! $tags->has_class( $class ) ) {
				continue;
			}
			$attrs = 'heading' === $field
				? acf_inline_text_editing_attrs( 'heading', array( 'placeholder' => __( 'Add heading', 'mrn-visual-editor' ) ) )
				: acf_inline_toolbar_editing_attrs( array( $field ) );
			if ( 'copy' === $field && $tags->next_tag( 'p' ) ) {
				$attrs = acf_inline_text_editing_attrs( 'copy', array( 'placeholder' => __( 'Add text', 'mrn-visual-editor' ) ) );
			}
			if ( 'image' !== $field ) {
				mrn_visual_apply_attrs( $tags, $attrs );
			}
			unset( $targets[ $field ] );
			break;
		}
	}

	$html = $tags->get_updated_html();
	if ( 'cards' === $slug ) {
		// Row management stays in ACF. Card text and images have individual targets.
		$targets['card_items'] = '';
	}
	// Empty optional fields have no matching markup. Keep them accessible in the preview.
	$labels = array(
		'heading'    => __( 'Add heading', 'mrn-visual-editor' ),
		'copy'       => __( 'Add text', 'mrn-visual-editor' ),
		'content'    => __( 'Add text', 'mrn-visual-editor' ),
		'body_text'  => __( 'Add text', 'mrn-visual-editor' ),
		'image'      => __( 'Choose image', 'mrn-visual-editor' ),
		'link'       => __( 'Add button', 'mrn-visual-editor' ),
		'card_items' => str_contains( $html, 'mrn-card-row__item' ) ? __( 'Manage cards', 'mrn-visual-editor' ) : __( 'Add cards', 'mrn-visual-editor' ),
	);
	return $html . mrn_visual_section_actions( array_intersect_key( $labels, $targets ) );
}

/**
 * Group optional editor controls outside the Stack row's layout.
 *
 * @param array<string,string> $actions Field names and button labels.
 * @param string               $buttons Additional escaped editor buttons.
 * @return string
 */
function mrn_visual_section_actions( $actions, $buttons = '' ) {
	if ( ! $actions && '' === $buttons ) {
		return '';
	}

	$html = '<div class="mrn-visual-actions" role="group" aria-label="' . esc_attr__( 'Section actions', 'mrn-visual-editor' ) . '">' . $buttons;
	foreach ( $actions as $field => $label ) {
		$attrs = 'image' === $field ? 'data-mrn-pick="image"' : acf_inline_toolbar_editing_attrs( array( $field ) );
		$html .= '<button type="button" class="mrn-visual-add" ' . $attrs . '>' . esc_html( $label ) . '</button>';
	}
	return $html . '</div>';
}

/**
 * ACF V3 render callback. Public requests use only the standard Stack renderers.
 *
 * @param array<string,mixed> $block ACF block.
 * @param string              $content Inner content, unused.
 * @param bool                $is_preview Whether the editor requested a preview.
 * @param int                 $post_id Current post.
 */
function mrn_visual_editor_render_block( $block, $content = '', $is_preview = false, $post_id = 0 ) {
	$layout = mrn_visual_editor_layouts()[ $block['name'] ?? '' ] ?? '';
	if ( ! $layout || ! function_exists( 'mrn_base_stack_render_builder_row' ) || ! function_exists( 'mrn_base_stack_render_hero_row' ) ) {
		return;
	}
	$slug    = substr( $block['name'], strlen( 'acf/mrn-' ) );
	$catalog = isset( mrn_visual_catalog_layouts()[ $block['name'] ] );
	$row     = $catalog ? mrn_visual_catalog_row( $slug, $layout ) : mrn_visual_editor_row( $slug, $layout );
	// Never fire third-party embeds or form shortcodes in the editing canvas.
	if ( ! $row || ( $is_preview && in_array( $slug, array( 'form', 'embed' ), true ) ) ) {
		if ( $is_preview ) {
			// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- The preview helper escapes the status and title.
			echo mrn_visual_catalog_preview( '', $slug, $row );
		}
		return;
	}
	if ( 'split' !== $slug ) {
		$row += mrn_visual_optional_text( $slug );
	}
	$widths  = mrn_visual_apply_width( $row, $slug );
	$spacing = mrn_visual_apply_spacing( $row, $slug );
	mrn_visual_apply_background( $row, $slug );

	// The Stack omits empty headings. Reserve that element only in the editor.
	$placeholder = '';
	if ( ! $catalog && $is_preview && 'split' !== $slug && '' === $row['heading'] && ( 'image' !== $slug || empty( $row['image'] ) ) ) {
		$placeholder    = wp_unique_id( 'mrn-visual-heading-placeholder-' );
		$row['heading'] = $placeholder;
	}

	$copy_placeholder = '';
	if ( $is_preview && in_array( $slug, array( 'hero', 'body', 'cta' ), true ) && 'plain' === get_field( 'field_mrn_visual_' . $slug . '_format' ) ) {
		$key = 'body' === $slug ? 'body_text' : 'content';
		if ( '' === $row[ $key ] ) {
			$copy_placeholder = wp_unique_id( 'mrn-visual-copy-placeholder-' );
			$row[ $key ]      = '<p>' . $copy_placeholder . '</p>';
		}
	}

	static $index = 0;
	ob_start();
	if ( 'hero' === $slug ) {
		mrn_base_stack_render_hero_row( $row, $post_id, $index++ );
	} else {
		mrn_base_stack_render_builder_row( $row, $post_id, $index++ );
	}
	$html = mrn_visual_design_markup( (string) ob_get_clean(), $slug, $spacing, $widths );
	if ( ! $is_preview ) {
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Trusted Stack output with allowlisted design attributes.
		echo $html;
		return;
	}
	if ( $catalog ) {
		$html = mrn_visual_catalog_preview( $html, $slug, $row );
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Stack markup with escaped editor controls.
		echo '<div class="mrn-content-builder mrn-visual-content">' . $html . '</div>';
		return;
	}
	$html = mrn_visual_quick_controls( $html, $slug, $row );
	if ( '' !== $copy_placeholder ) {
		$html = str_replace( $copy_placeholder, '', $html );
	}
	if ( '' !== $placeholder ) {
		$html = str_replace( $placeholder, '', $html );
	}
	// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Stack escapes markup, ACF and the HTML API escape control attributes.
	echo '<div class="mrn-content-builder mrn-visual-content">' . mrn_visual_editor_preview( $html, $slug ) . '</div>';
}
