<?php
/**
 * Share-image fallback for public pages built with Hero Rows.
 *
 * @package mrn-base-stack
 */

/**
 * Resolve the first eligible hero image from WordPress media.
 *
 * @param WP_Post $post Post being shared.
 * @return array{url:string,width:int,height:int,alt:string}|array{}
 */
function mrn_base_stack_get_hero_share_image( WP_Post $post ) {
	if ( '' !== $post->post_password || ! is_post_publicly_viewable( $post ) || ! function_exists( 'get_field' ) ) {
		return array();
	}

	if ( mrn_base_stack_builder_field_is_empty( 'page_hero_rows', $post->ID ) ) {
		return array();
	}

	$rows = get_field( 'page_hero_rows', $post->ID );
	foreach ( (array) $rows as $row ) {
		if ( ! in_array( $row['acf_fc_layout'] ?? '', array( 'basic_block', 'two_column_split' ), true ) ) {
			continue;
		}

		foreach ( array( $row['image'] ?? null, $row['background_image'] ?? null ) as $image ) {
			$image_id = mrn_base_stack_get_image_attachment_id( $image );
			$source   = $image_id ? wp_get_attachment_image_src( $image_id, 'full' ) : false;
			if ( ! $source || ! $source[1] || ! $source[2] ) {
				continue;
			}

			$url = esc_url_raw( $source[0], array( 'http', 'https' ) );
			if ( ! wp_parse_url( $url, PHP_URL_SCHEME ) || ! wp_parse_url( $url, PHP_URL_HOST ) ) {
				continue;
			}

			return array(
				'url'    => $url,
				'width'  => (int) $source[1],
				'height' => (int) $source[2],
				'alt'    => mrn_base_stack_get_image_alt( $image, $image_id ),
			);
		}
	}

	return array();
}

/**
 * Supply Open Graph image markup when SEOPress has no selected image.
 *
 * @param string $html Existing SEOPress image markup.
 * @return string
 */
function mrn_base_stack_filter_hero_open_graph_image( $html ) {
	if ( ! empty( $html ) || ! is_singular() || is_preview() ) {
		return $html;
	}

	$post  = get_queried_object();
	$image = $post instanceof WP_Post ? mrn_base_stack_get_hero_share_image( $post ) : array();
	if ( ! $image ) {
		return $html;
	}

	$html  = '<meta property="og:image" content="' . esc_url( $image['url'] ) . '">' . "\n";
	$html .= '<meta property="og:image:width" content="' . esc_attr( $image['width'] ) . '">' . "\n";
	$html .= '<meta property="og:image:height" content="' . esc_attr( $image['height'] ) . '">' . "\n";
	if ( '' !== $image['alt'] ) {
		$html .= '<meta property="og:image:alt" content="' . esc_attr( $image['alt'] ) . '">' . "\n";
	}

	return $html;
}
add_filter( 'seopress_social_og_thumb', 'mrn_base_stack_filter_hero_open_graph_image', 20 );

/**
 * Match the oEmbed thumbnail to the hero when the provider has no image.
 *
 * @param array   $data oEmbed response data.
 * @param WP_Post $post Post being embedded.
 * @return array
 */
function mrn_base_stack_filter_hero_oembed_thumbnail( $data, $post ) {
	if ( empty( $data['thumbnail_url'] ) ) {
		$image = mrn_base_stack_get_hero_share_image( $post );
		if ( $image ) {
			$data['thumbnail_url']    = $image['url'];
			$data['thumbnail_width']  = $image['width'];
			$data['thumbnail_height'] = $image['height'];
		}
	}

	return $data;
}
add_filter( 'oembed_response_data', 'mrn_base_stack_filter_hero_oembed_thumbnail', 20, 2 );
