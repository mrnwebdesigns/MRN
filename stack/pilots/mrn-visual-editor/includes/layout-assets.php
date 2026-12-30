<?php
/**
 * Declare assets before wp_head for visual sections stored in post_content.
 *
 * @package MRNVisualEditor
 */

namespace MRN\VisualEditor;

defined( 'ABSPATH' ) || exit;

/** Respect the active WordPress preview, which can include unsaved section changes. */
function layout_asset_content( $post_id ) {
	$preview = is_preview() ? get_post() : null;
	return $preview && $preview->ID === (int) $post_id ? $preview->post_content : get_post_field( 'post_content', $post_id, 'raw' );
}

// The comparison template enqueues its own footer script. Its CSS belongs in the head.
add_filter(
	'mrn_base_stack_layout_style_keys_for_post',
	static function ( $keys, $post_id ) {
		if ( is_visual( $post_id ) && ( is_admin() || has_block( 'acf/mrn-comparison', layout_asset_content( $post_id ) ) ) ) {
			$keys['before_after'] = true;
		}
		return $keys;
	},
	10,
	2
);

/** ACF stores both ordinary names and field keys, with flattened repeater names. */
function layout_asset_fields( $name, array $data ) {
	$prefix = 'field_mrn_visual_' . substr( $name, strlen( 'acf/mrn-' ) ) . '_';
	$fields = array();
	foreach ( $data as $key => $value ) {
		if ( ! is_string( $key ) || str_starts_with( $key, '_' ) ) {
			continue;
		}
		$field            = str_starts_with( $key, $prefix ) ? substr( $key, strlen( $prefix ) ) : $key;
		$fields[ $field ] = $value;
	}
	return $fields;
}

/** Use the Stack's component manifest and dependency ordering without rendering rows twice. */
function layout_asset_needs( $needs, $post_id ) {
	if ( ! is_visual( $post_id ) ) {
		return $needs;
	}
	$layouts = mrn_visual_editor_layouts();
	$visited = array( $post_id => true );
	$content = layout_asset_content( $post_id );
	foreach ( parse_blocks( $content ) as $block ) {
		$name   = $block['blockName'] ?? '';
		$layout = $layouts[ $name ] ?? '';
		$data   = $block['attrs']['data'] ?? array();
		if ( ! $layout || ! is_array( $data ) ) {
			continue;
		}
		$fields = layout_asset_fields( $name, $data );
		switch ( $layout ) {
			case 'slider':
				if ( ! empty( $fields['slider_items'] ) ) {
					$needs['slider'] = true;
				}
				break;
			case 'logos':
				if ( 'slider' === ( $fields['display_mode'] ?? '' ) && ! empty( $fields['logo_items'] )
					&& ! in_array( $fields['logos_presentation'] ?? '', array( 'labeled', 'icons', 'auto-grid' ), true ) ) {
					$needs['slider'] = true;
				}
				break;
			case 'tabbed_layout':
				if ( ! empty( $fields['tabs'] ) ) {
					$needs['tabs'] = true;
				}
				break;
			case 'video':
				if ( ! empty( $fields['video_remote'] ) || ! empty( $fields['video_upload'] ) ) {
					$modal = 'modal' === ( $fields['video_display_mode'] ?? '' ) && ! empty( $fields['video_thumbnail'] );
					$needs[ $modal ? 'video_modal' : 'deferred_media' ] = true;
				}
				break;
			case 'faq':
			case 'faq_block':
				$needs['faq'] = true;
				break;
			case 'reusable_block':
				if ( function_exists( 'mrn_visual_source_id' ) && function_exists( 'mrn_base_stack_collect_front_end_component_needs_for_post' ) ) {
					$id = mrn_visual_source_id( 'library', $fields['block'] ?? 0 );
					if ( $id && ! isset( $visited[ $id ] ) ) {
						$needs = mrn_base_stack_collect_front_end_component_needs_for_post( $id, $needs, $visited );
					}
				}
				break;
			case 'content_lists':
				$type = $fields['source'] ?? '';
				if ( 'testimonial' === $type ) {
					$needs['deferred_media'] = true;
				} elseif ( 'resource' === $type && ( ! isset( $fields['link_items'] ) || ! empty( $fields['link_items'] ) ) ) {
					$needs['video_modal'] = true;
				}
				if ( 'articles' === ( $fields['record_presentation'] ?? '' ) ) {
					$needs['articles'] = true;
					if ( 'client-tabs' === ( $fields['article_filters'] ?? '' ) || ! empty( $fields['article_load_more'] ) ) {
						$needs['article_filters'] = true;
					}
				}
				break;
		}
	}
	return $needs;
}
add_filter( 'mrn_base_stack_front_end_component_needs', __NAMESPACE__ . '\\layout_asset_needs', 10, 2 );
