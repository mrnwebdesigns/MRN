<?php
/**
 * Additional visual sections use selected fields from the active Stack.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

/** Page-specific aliases for CTA and FAQ share their canonical block. */
function mrn_visual_catalog_layouts() {
	return array(
		'acf/mrn-basic'      => 'basic_block',
		'acf/mrn-grid'       => 'grid',
		'acf/mrn-slider'     => 'slider',
		'acf/mrn-tabs'       => 'tabbed_layout',
		'acf/mrn-comparison' => 'before_after',
		'acf/mrn-video'      => 'video',
		'acf/mrn-logos'      => 'logos',
		'acf/mrn-stats'      => 'stats',
		'acf/mrn-showcase'   => 'showcase',
		'acf/mrn-faq'        => 'faq',
		'acf/mrn-jump'       => 'faq_jump_nav',
		'acf/mrn-library'    => 'reusable_block',
		'acf/mrn-posts'      => 'content_lists',
		'acf/mrn-form'       => 'wpforms',
		'acf/mrn-search'     => 'searchwp_form',
		'acf/mrn-embed'      => 'external_widget',
	);
}

/** Respect the site's Add Row settings without unregistering saved content. */
function mrn_visual_insertable_blocks( $post_id ) {
	if ( ! function_exists( 'mrn_base_stack_get_builder_layout_allowlist_configured_names' ) || ! function_exists( 'mrn_base_stack_get_builder_layout_allowlist_catalog' ) ) {
		return mrn_visual_editor_block_names();
	}
	$allowed = array();
	foreach ( array( 'page_content_rows', 'page_hero_rows' ) as $target ) {
		$catalog            = mrn_base_stack_get_builder_layout_allowlist_catalog( $target );
		$allowed[ $target ] = mrn_base_stack_get_builder_layout_allowlist_configured_names( $post_id, $target, $catalog );
	}
	$names = array();
	foreach ( mrn_visual_editor_layouts() as $name => $layout ) {
		$target = 'acf/mrn-hero' === $name ? 'page_hero_rows' : 'page_content_rows';
		if ( in_array( $layout, $allowed[ $target ], true ) ) {
			$names[] = $name;
		}
	}
	return $names;
}

/**
 * Only expose fields that feed a supported renderer. Keep nested structures
 * small enough to work in a Gutenberg inspector. Never import an entire
 * flexible-content tree, its field IDs, or Classic-only conditional logic.
 */
function mrn_visual_catalog_controls() {
	return array(
		'basic'      => 'content image image_placement links',
		'grid'       => 'grid_items columns equal_height',
		'slider'     => 'slider_items per_page show_arrows show_pagination',
		'tabs'       => 'tabs tab_position tab_style',
		'comparison' => 'before_image before_label after_image after_label image_caption divider_position',
		'video'      => 'video_remote video_upload video_poster video_display_mode video_thumbnail content',
		'logos'      => 'logos_presentation display_mode logo_items logos_description per_page show_arrows show_pagination',
		'stats'      => 'stat_items columns show_dividers',
		'showcase'   => 'showcase_items showcase_presentation',
		'faq'        => 'faq_items start_open faq_exclusive',
		'jump'       => 'jump_nav_entries jump_nav_aria_label',
		'library'    => '',
		'posts'      => 'posts_per_page list_style orderby order show_featured_image show_publish_date show_excerpt link_items',
		'form'       => 'intro form_layout',
		'search'     => 'intro form_layout',
		'embed'      => 'intro',
	);
}

/** Get only the selected sources, including seamless Reusable Library clones. */
function mrn_visual_catalog_sources() {
	static $sources = null;
	if ( null === $sources ) {
		$sources = array();
		$parent  = function_exists( 'acf_get_local_field' ) ? acf_get_local_field( 'field_mrn_page_content_rows' ) : null;
		if ( is_array( $parent ) && function_exists( 'mrn_base_stack_get_hydrated_local_flexible_layouts' ) ) {
			// Loading the full tab field would expand every nested layout just
			// to use the tab label. Read that single level from ACF instead.
			$names   = array_diff( array_values( mrn_visual_catalog_layouts() ), array( 'tabbed_layout' ) );
			$layouts = mrn_base_stack_get_hydrated_local_flexible_layouts( $parent, $names );
			foreach ( $layouts as $layout ) {
				$sources[ $layout['name'] ] = array_column( $layout['sub_fields'], null, 'name' );
			}
			$keys = array_column( $parent['layouts'], 'key', 'name' );
			foreach ( (array) acf_get_local_fields( $parent['key'] ) as $field ) {
				if ( ( $field['parent_layout'] ?? '' ) !== ( $keys['tabbed_layout'] ?? null ) ) {
					continue;
				}
				if ( 'tabs' === $field['name'] ) {
					$field['sub_fields'] = acf_get_local_fields( $field['key'] );
				}
				$sources['tabbed_layout'][ $field['name'] ] = $field;
			}
		}
	}
	return $sources;
}

/** Project a Stack field into a block-specific key space. */
function mrn_visual_catalog_field( $source, $prefix ) {
	$name         = $source['name'];
	$field        = array_intersect_key(
		$source,
		array_flip( array( 'name', 'type', 'label', 'required', 'default_value', 'choices', 'min', 'max', 'step', 'mime_types', 'button_label' ) )
	);
	$field['key'] = $prefix . $name;
	if ( 'repeater' === $field['type'] ) {
		$children            = array(
			'grid_items'       => 'heading content links',
			'slider_items'     => 'image heading content links',
			'tabs'             => 'tab_label',
			'logo_items'       => 'image item_label links',
			'stat_items'       => 'value item_label animate_value',
			'showcase_items'   => 'image record_heading record_content links',
			'faq_items'        => 'question answer',
			'jump_nav_entries' => 'label anchor',
			'links'            => 'link is_button',
		);
		$fields              = array_column( $source['sub_fields'], null, 'name' );
		$path                = $field['key'] . '_';
		$field['layout']     = 'block';
		$field['sub_fields'] = array();
		foreach ( explode( ' ', $children[ $name ] ) as $child ) {
			if ( isset( $fields[ $child ] ) ) {
				$field['sub_fields'][] = mrn_visual_catalog_field( $fields[ $child ], $path );
			}
		}
		if ( 'tabs' === $name ) {
			$field['sub_fields'][] = mrn_visual_catalog_field(
				array(
					'type'  => 'wysiwyg',
					'name'  => 'panel',
					'label' => __( 'Panel text', 'mrn-visual-editor' ),
				),
				$path
			);
			$field['sub_fields'][] = mrn_visual_catalog_field(
				array(
					'type'  => 'image',
					'name'  => 'image',
					'label' => __( 'Panel image', 'mrn-visual-editor' ),
				),
				$path
			);
		}
		$field['mrn_visual_children'] = array_column( $field['sub_fields'], 'key' );
		if ( 'faq_items' === $name ) {
			$field['label']        = __( 'Questions and answers', 'mrn-visual-editor' );
			$field['button_label'] = __( 'Add question', 'mrn-visual-editor' );
		}
		if ( 'links' === $name ) {
			$field['label'] = __( 'Links', 'mrn-visual-editor' );
		}
		if ( 'jump_nav_entries' === $name ) {
			$field['instructions'] = __( 'Use the Anchor ID of each destination section, without the # sign.', 'mrn-visual-editor' );
		}
	} elseif ( 'wysiwyg' === $field['type'] ) {
		$field['toolbar']      = 'basic';
		$field['media_upload'] = 0;
	} elseif ( in_array( $field['type'], array( 'image', 'file' ), true ) ) {
		$field['return_format'] = 'id';
		$field['preview_size']  = 'medium';
	} elseif ( 'posts_per_page' === $name ) {
		$field['max'] = 24;
	}

	if ( 'field_mrn_visual_logos_logo_items_item_label' === $field['key'] ) {
		$field['instructions'] = __( 'Shown with the Labeled Logos presentation.', 'mrn-visual-editor' );
	}
	$depends = array(
		'display_mode'      => array( 'logos_presentation', '' ),
		'logos_description' => array( 'logos_presentation', 'labeled' ),
		'video_thumbnail'   => array( 'video_display_mode', 'modal' ),
		'per_page'          => array( 'display_mode', 'slider' ),
		'show_arrows'       => array( 'display_mode', 'slider' ),
		'show_pagination'   => array( 'display_mode', 'slider' ),
	);
	if ( isset( $depends[ $name ] ) && ( 'video_thumbnail' === $name || 'field_mrn_visual_logos_' === $prefix ) ) {
		list( $control, $value )    = $depends[ $name ];
		$field['conditional_logic'] = array(
			array(
				array(
					'field'    => $prefix . $control,
					'operator' => '==',
					'value'    => $value,
				),
			),
		);
		if ( 'slider' === $value ) {
			$field['conditional_logic'][0][] = array(
				'field'    => $prefix . 'logos_presentation',
				'operator' => '==',
				'value'    => '',
			);
		}
	}
	return $field;
}

// The Stack adds Classic tabs and item options by repeater name. Keep
// unrendered values in the form for round trips, but only expose the keys
// this visual block actually reads. Never touch Classic repeaters.
add_filter(
	'acf/load_field/type=repeater',
	static function ( $field ) {
		if ( empty( $field['mrn_visual_children'] ) || ! str_starts_with( $field['key'], 'field_mrn_visual_' ) ) {
			return $field;
		}
		$children = array();
		foreach ( $field['sub_fields'] as $child ) {
			if ( ! in_array( $child['key'], $field['mrn_visual_children'], true ) ) {
				if ( in_array( $child['type'], array( 'tab', 'accordion', 'message' ), true ) ) {
					continue;
				}
				$child['wrapper']['class'] = trim( ( $child['wrapper']['class'] ?? '' ) . ' mrn-visual-unused' );
			}
			if ( 'links' === $child['name'] ) {
				$child['label'] = __( 'Links', 'mrn-visual-editor' );
			}
			$child['wrapper']['width'] = '';
			$children[]                = $child;
		}
		$field['sub_fields'] = $children;
		return $field;
	},
	1010
);

/** Keep internal content libraries and private post types out of post lists. */
function mrn_visual_list_types() {
	$choices = mrn_base_stack_get_content_list_post_type_choices();
	$public  = get_post_types(
		array(
			'public'             => true,
			'publicly_queryable' => true,
		)
	);
	unset( $public['attachment'] );
	return array_intersect_key( $choices, $public );
}

/** Return the same schema for registration and for reading the block. */
function mrn_visual_catalog_fields( $slug ) {
	static $schemas = array();
	if ( isset( $schemas[ $slug ] ) ) {
		return $schemas[ $slug ];
	}
	$prefix = 'field_mrn_visual_' . $slug . '_';
	$layout = mrn_visual_catalog_layouts()[ 'acf/mrn-' . $slug ];
	$source = mrn_visual_catalog_sources()[ $layout ] ?? array();
	$fields = array();
	if ( isset( $source['heading'] ) ) {
		$fields[] = mrn_visual_catalog_field( $source['heading'], $prefix );
	}
	if ( in_array( $slug, array( 'form', 'library', 'embed' ), true ) ) {
		$fields = array_merge( $fields, mrn_visual_source_fields( $slug ) );
	} elseif ( 'posts' === $slug ) {
		$fields[] = array(
			'key'           => $prefix . 'source',
			'name'          => 'source',
			'label'         => __( 'Content type', 'mrn-visual-editor' ),
			'type'          => 'select',
			'choices'       => mrn_visual_list_types(),
			'default_value' => 'post',
		);
	}
	foreach ( explode( ' ', mrn_visual_catalog_controls()[ $slug ] ) as $name ) {
		if ( '' !== $name && isset( $source[ $name ] ) ) {
			$fields[] = mrn_visual_catalog_field( $source[ $name ], $prefix );
		}
	}
	if ( isset( $source['anchor'] ) ) {
		$fields[] = mrn_visual_catalog_field( $source['anchor'], $prefix );
	}
	$schemas[ $slug ] = $fields;
	return $fields;
}

/** Read raw ACF data once, preserving explicit zeroes and nested field keys. */
function mrn_visual_catalog_value( $field, $value ) {
	if ( null === $value || ( false === $value && 'true_false' !== $field['type'] ) ) {
		$value = $field['default_value'] ?? '';
	}
	$text = is_scalar( $value ) ? (string) $value : '';
	switch ( $field['type'] ) {
		case 'repeater':
			$rows = array();
			foreach ( (array) $value as $item ) {
				if ( ! is_array( $item ) ) {
					continue;
				}
				$row = array();
				foreach ( $field['sub_fields'] as $child ) {
					$row[ $child['name'] ] = mrn_visual_catalog_value( $child, $item[ $child['key'] ] ?? $item[ $child['name'] ] ?? null );
				}
				$rows[] = $row;
				if ( ! empty( $field['max'] ) && count( $rows ) >= (int) $field['max'] ) {
					break;
				}
			}
			return $rows;
		case 'link':
			if ( ! is_array( $value ) || empty( $value['url'] ) || ! is_string( $value['url'] ) ) {
				return array();
			}
			return array(
				'url'    => esc_url_raw( $value['url'] ),
				'title'  => sanitize_text_field( $value['title'] ?? '' ),
				'target' => '_blank' === ( $value['target'] ?? '' ) ? '_blank' : '',
			);
		case 'wysiwyg':
			return wp_kses_post( $text );
		case 'image':
			return absint( $text );
		case 'file':
			$id   = absint( $text );
			$mime = $id ? get_post_mime_type( $id ) : '';
			return in_array( $mime, array( 'video/mp4', 'video/webm', 'video/quicktime' ), true )
				? array(
					'url'       => wp_get_attachment_url( $id ),
					'mime_type' => $mime,
				)
				: array();
		case 'url':
			return esc_url_raw( $text, array( 'https' ) );
		case 'true_false':
			return '1' === $text;
		case 'button_group':
		case 'select':
			return isset( $field['choices'][ $text ] ) ? $text : ( $field['default_value'] ?? '' );
		case 'number':
		case 'range':
			$min = is_numeric( $field['min'] ?? '' ) ? (int) $field['min'] : 0;
			$max = is_numeric( $field['max'] ?? '' ) ? (int) $field['max'] : 100;
			return max( $min, min( $max, (int) $text ) );
		default:
			return sanitize_text_field( $text );
	}
}

/** Prepare only known row values for the Stack renderer. */
function mrn_visual_catalog_row( $slug, $layout ) {
	if ( empty( mrn_visual_catalog_sources()[ $layout ] ) ) {
		return array();
	}
	$row = array( 'acf_fc_layout' => $layout );
	foreach ( mrn_visual_catalog_fields( $slug ) as $field ) {
		if ( in_array( $field['name'], array( 'form', 'block', 'embed_url', 'embed_title' ), true ) ) {
			continue;
		}
		$row[ $field['name'] ] = mrn_visual_catalog_value( $field, get_field( $field['key'], false, false ) );
	}
	if ( in_array( $slug, array( 'form', 'library', 'embed' ), true ) ) {
		return mrn_visual_source_row( $slug, $row );
	}
	if ( 'jump' === $slug ) {
		// The legacy automatic index reads flexible meta, not block content.
		$row['jump_nav_source'] = 'manual';
	}
	if ( 'posts' === $slug ) {
		if ( ! isset( mrn_visual_list_types()[ $row['source'] ] ) ) {
			return array();
		}
		$row['list_post_type'] = $row['source'];
		unset( $row['source'] );
	}
	if ( 'tabs' === $slug && ! empty( $row['tabs'] ) ) {
		foreach ( $row['tabs'] as $index => $tab ) {
			// The Stack reads one row per tab. An image row carries its own copy.
			$panel                 = $tab['image']
				? array(
					'acf_fc_layout'      => 'image_content',
					'image'              => $tab['image'],
					'content'            => $tab['panel'],
					'image_media_sizing' => 'natural',
				)
				: array(
					'acf_fc_layout' => 'body_text',
					'body_text'     => $tab['panel'],
				);
			$row['tabs'][ $index ] = array(
				'tab_label'  => $tab['tab_label'],
				'panel_rows' => array( $panel ),
			);
		}
	}
	return $row;
}

/** Only the outer heading and intro are eligible for direct editing. */
function mrn_visual_catalog_preview( $html, $slug, $row ) {
	$block   = WP_Block_Type_Registry::get_instance()->get_registered( 'acf/mrn-' . $slug );
	$buttons = 'logos' === $slug ? mrn_visual_add_logo_button( $row ) : '';
	if ( '' === trim( $html ) ) {
		$message = $block->description;
		if ( 'form' === $slug && ! empty( $row['form'] ) ) {
			$message = get_the_title( $row['form'] );
		} elseif ( 'embed' === $slug && ! empty( $row['embed_title'] ) ) {
			$message = $row['embed_title'];
		}
		$buttons .= '<button type="button" class="mrn-visual-add" data-mrn-expand>' . esc_html__( 'Edit content', 'mrn-visual-editor' ) . '</button>';
		return '<div class="mrn-visual-setup"><strong>' . esc_html( $block->title ) . '</strong><span>' . esc_html( $message ) . '</span>' .
			mrn_visual_section_actions( array(), $buttons ) . '</div>';
	}
	if ( 'library' === $slug ) {
		return $html;
	}
	$targets = array(
		'mrn-ui__heading' => 'heading',
		'mrn-ui__label'   => 'label',
		'mrn-ui__sub'     => 'subheading',
		'mrn-ui__text'    => 'basic' === $slug || 'video' === $slug ? 'content' : 'intro',
	);
	$tags    = new WP_HTML_Tag_Processor( $html );
	while ( $targets && $tags->next_tag() ) {
		foreach ( $targets as $class => $name ) {
			if ( empty( $row[ $name ] ) ) {
				unset( $targets[ $class ] );
			} elseif ( $tags->has_class( $class ) ) {
				$attrs = 'mrn-ui__text' === $class ? acf_inline_toolbar_editing_attrs( array( $name ) ) : acf_inline_text_editing_attrs( $name );
				mrn_visual_apply_attrs( $tags, $attrs );
				unset( $targets[ $class ] );
			}
		}
	}
	$actions = array();
	foreach ( mrn_visual_catalog_fields( $slug ) as $field ) {
		if ( 'repeater' === $field['type'] ) {
			/* translators: %s: name of the editable collection. */
			$actions[ $field['name'] ] = sprintf( __( 'Edit %s', 'mrn-visual-editor' ), $field['label'] );
		}
	}
	$html = $tags->get_updated_html();
	if ( 'logos' === $slug ) {
		$html = mrn_visual_logos_preview( $html, $row );
	}
	return $html . mrn_visual_section_actions( $actions, $buttons );
}
