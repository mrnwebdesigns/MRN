<?php
/**
 * Published record references and URL-only provider embeds.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

/** Use the same visibility rules in the picker and at render time. */
function mrn_visual_source_types( $slug ) {
	if ( 'form' === $slug ) {
		return post_type_exists( 'wpforms' ) && shortcode_exists( 'wpforms' ) ? array( 'wpforms' ) : array();
	}
	if ( 'library' !== $slug || ! function_exists( 'mrn_rbl_get_post_types' ) || ! function_exists( 'mrn_rbl_is_post_type_visible' ) ) {
		return array();
	}
	return array_values(
		array_filter(
			mrn_rbl_get_post_types(),
			static function ( $type ) {
				return post_type_exists( $type ) && mrn_rbl_is_post_type_visible( $type );
			}
		)
	);
}

/** Return the source fields only. Headings and layout controls are shared. */
function mrn_visual_source_fields( $slug ) {
	$prefix = 'field_mrn_visual_' . $slug . '_';
	if ( 'embed' === $slug ) {
		return array(
			array(
				'key'          => $prefix . 'embed_url',
				'name'         => 'embed_url',
				'label'        => __( 'Embed URL', 'mrn-visual-editor' ),
				'type'         => 'url',
				'required'     => 1,
				'instructions' => __( 'Paste an HTTPS YouTube or Vimeo video link, or the source URL from Google Maps Embed a map.', 'mrn-visual-editor' ),
			),
			array(
				'key'          => $prefix . 'embed_title',
				'name'         => 'embed_title',
				'label'        => __( 'Accessible title', 'mrn-visual-editor' ),
				'type'         => 'text',
				'required'     => 1,
				'instructions' => __( 'Describe the video or map for screen reader users.', 'mrn-visual-editor' ),
			),
		);
	}

	if ( ! in_array( $slug, array( 'form', 'library' ), true ) ) {
		return array();
	}
	$name  = 'form' === $slug ? 'form' : 'block';
	$types = mrn_visual_source_types( $slug );
	return array(
		array(
			'key'           => $prefix . $name,
			'name'          => $name,
			'label'         => 'form' === $slug ? __( 'Form', 'mrn-visual-editor' ) : __( 'Reusable block', 'mrn-visual-editor' ),
			'type'          => 'post_object',
			// ACF interprets an empty post type list as all types.
			'post_type'     => $types ? $types : array( 'mrn_no_source' ),
			'post_status'   => array( 'publish' ),
			'return_format' => 'id',
			'ui'            => 1,
			'multiple'      => 0,
			'required'      => 1,
			'instructions'  => 'form' === $slug
				? __( 'Choose a published WPForms form.', 'mrn-visual-editor' )
				: __( 'Changes to the original reusable block appear everywhere it is used.', 'mrn-visual-editor' ),
		),
	);
}

foreach ( array( 'field_mrn_visual_form_form', 'field_mrn_visual_library_block' ) as $mrn_visual_source_key ) {
	add_filter(
		'acf/fields/post_object/query/key=' . $mrn_visual_source_key,
		static function ( $args ) {
			$args['has_password'] = false;
			return $args;
		}
	);
}
unset( $mrn_visual_source_key );

/** Rebuild an approved player URL from its identifier. Never accept authored embed markup. */
function mrn_visual_embed_src( $value ) {
	if ( ! is_string( $value ) || preg_match( '/[\x00-\x20<>"\'\[\]\\\\]/', $value ) ) {
		return '';
	}
	$url = wp_parse_url( $value );
	if ( ! is_array( $url ) || 'https' !== strtolower( $url['scheme'] ?? '' ) || isset( $url['user'] ) || isset( $url['pass'] ) || isset( $url['port'] ) ) {
		return '';
	}
	$host = strtolower( $url['host'] ?? '' );
	$path = $url['path'] ?? '';
	$args = array();
	wp_parse_str( $url['query'] ?? '', $args );

	if ( in_array( $host, array( 'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com' ), true ) ) {
		$id = '';
		if ( 'youtu.be' === $host ) {
			$id = substr( $path, 1 );
		} elseif ( '/watch' === $path ) {
			$id = $args['v'] ?? '';
		} elseif ( preg_match( '~^/(?:embed|shorts)/([a-zA-Z0-9_-]{11})$~D', $path, $matches ) ) {
			$id = $matches[1];
		}
		return is_string( $id ) && preg_match( '/^[a-zA-Z0-9_-]{11}$/D', $id ) ? 'https://www.youtube-nocookie.com/embed/' . $id : '';
	}
	if ( in_array( $host, array( 'vimeo.com', 'www.vimeo.com', 'player.vimeo.com' ), true ) && preg_match( '~^/(?:video/)?([1-9][0-9]*)/?$~D', $path, $matches ) ) {
		return 'https://player.vimeo.com/video/' . $matches[1];
	}
	if ( in_array( $host, array( 'www.google.com', 'google.com' ), true ) && '/maps/embed' === $path && is_string( $args['pb'] ?? null ) && str_starts_with( $args['pb'], '!' ) ) {
		return 'https://www.google.com/maps/embed?pb=' . str_replace( '%21', '!', rawurlencode( $args['pb'] ) );
	}
	return '';
}

add_filter(
	'acf/validate_value/key=field_mrn_visual_embed_embed_url',
	static function ( $valid, $value ) {
		if ( true === $valid && ! mrn_visual_embed_src( $value ) ) {
			return __( 'Use a supported HTTPS video link or Google Maps embed URL.', 'mrn-visual-editor' );
		}
		return $valid;
	},
	10,
	2
);

/**
 * Validate selected records for both asset discovery and output.
 * ACF stores a single post ID as an integer or a decimal string.
 */
function mrn_visual_source_id( $slug, $value ) {
	$types = mrn_visual_source_types( $slug );
	if ( ! $types ) {
		return 0;
	}
	if ( ( ! is_string( $value ) && ! is_int( $value ) ) || ! preg_match( '/^[1-9][0-9]*$/D', (string) $value ) ) {
		return 0;
	}
	$post = get_post( (int) $value );
	if ( ! $post || ! in_array( $post->post_type, $types, true ) || 'publish' !== $post->post_status || '' !== $post->post_password ) {
		return 0;
	}
	return (int) $post->ID;
}

/** Resolve again on every render so unpublished or unavailable content disappears. */
function mrn_visual_source_row( $slug, $row ) {
	$prefix = 'field_mrn_visual_' . $slug . '_';
	if ( 'embed' === $slug ) {
		$src   = mrn_visual_embed_src( get_field( $prefix . 'embed_url', false, false ) );
		$title = sanitize_text_field( get_field( $prefix . 'embed_title', false, false ) );
		if ( '' === $src || '' === $title ) {
			return array();
		}
		// The Stack adds the title after its shortcode pass. Keep all authored text out of that pass.
		$row['embed_title']  = $title;
		$row['embed_layout'] = 'ratio';
		$row['embed_code']   = sprintf( '<iframe src="%s" loading="lazy" allowfullscreen="allowfullscreen"></iframe>', esc_url( $src, array( 'https' ) ) );
		return $row;
	}

	$name = 'form' === $slug ? 'form' : 'block';
	$id   = mrn_visual_source_id( $slug, get_field( $prefix . $name, false, false ) );
	if ( ! $id ) {
		return array();
	}
	$row[ $name ] = $id;
	return $row;
}
