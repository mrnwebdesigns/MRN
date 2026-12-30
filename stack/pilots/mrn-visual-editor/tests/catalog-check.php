<?php
/**
 * Read-only editor catalogue smoke check for the populated Local Hub clone.
 *
 * @package MRNVisualEditor
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}
if ( 'local' !== wp_get_environment_type() || 'visual' !== basename( dirname( ABSPATH ) ) || ! current_user_can( 'edit_pages' ) ) {
	WP_CLI::error( 'Run as an editor on the visual Local Hub clone.' );
}
$layouts = mrn_visual_editor_layouts();
unset( $layouts['acf/mrn-hero'] );
$catalog = mrn_base_stack_get_builder_layout_allowlist_catalog( 'page_content_rows' );
$allowed = mrn_base_stack_get_builder_layout_allowlist_configurable_names( $catalog, 'page_content_rows' );
$missing = array_diff( $allowed, $layouts );
if ( $missing ) {
	WP_CLI::error( 'Unmapped layouts: ' . implode( ', ', $missing ) );
}
$keys         = array();
$check_fields = static function ( $fields ) use ( &$check_fields, &$keys ) {
	foreach ( $fields as $field ) {
		$key = $field['key'];
		if ( isset( $keys[ $key ] ) || ! acf_get_field( $key ) ) {
			WP_CLI::error( 'Duplicate or missing field ' . $key );
		}
		$keys[ $key ] = true;
		if ( ! empty( $field['sub_fields'] ) ) {
			$check_fields( $field['sub_fields'] );
		}
	}
};
foreach ( mrn_visual_editor_block_names() as $name ) {
	if ( ! WP_Block_Type_Registry::get_instance()->is_registered( $name ) ) {
		WP_CLI::error( 'Unregistered block ' . $name );
	}
	$check_fields( mrn_visual_editor_fields( substr( $name, 8 ) ) );
}
$image_ids = get_posts(
	array(
		'post_type'      => 'attachment',
		'post_status'    => 'inherit',
		'post_mime_type' => 'image/jpeg',
		'numberposts'    => 2,
		'fields'         => 'ids',
	)
);
if ( count( $image_ids ) < 2 ) {
	WP_CLI::error( 'Expected at least two JPEG attachments.' );
}
$media   = $image_ids[0];
$pick    = static function ( $slug ) {
	$found = get_posts(
		array(
			'post_type'    => mrn_visual_source_types( $slug ),
			'post_status'  => 'publish',
			'numberposts'  => 1,
			'has_password' => false,
			'fields'       => 'ids',
		)
	);
	return $found[0] ?? 0;
};
$link    = array(
	array(
		'link'      => array(
			'title'  => 'Test link',
			'url'    => home_url( '/' ),
			'target' => '',
		),
		'is_button' => 1,
	),
);
$cases   = array(
	'basic'      => array(
		'content' => '<p>Some text</p>',
		'image'   => $media,
		'links'   => $link,
	),
	'grid'       => array(
		'grid_items' => array(
			array(
				'heading' => 'Grid entry',
				'content' => '<p>Grid text</p>',
				'links'   => $link,
			),
			array( 'heading' => 'Grid next' ),
		),
	),
	'slider'     => array(
		'slider_items' => array(
			array(
				'heading' => 'Slide one',
				'image'   => $media,
			),
			array( 'heading' => 'Slide two' ),
		),
	),
	'tabs'       => array(
		'tabs' => array(
			array(
				'tab_label' => 'First panel',
				'panel'     => '<p>First content</p>',
			),
			array(
				'tab_label' => 'Other panel',
				'panel'     => '<p>Next content</p>',
				'image'     => $media,
			),
		),
	),
	'comparison' => array(
		'before_image' => $media,
		'after_image'  => $image_ids[1],
		'before_label' => 'Earlier',
		'after_label'  => 'Later',
	),
	'video'      => array(
		'video_remote' => 'https://vimeo.com/123456789',
		'video_poster' => $media,
	),
	'logos'      => array(
		'logo_items' => array(
			array(
				'image'      => $media,
				'item_label' => 'Partner one',
			),
		),
	),
	'stats'      => array(
		'stat_items' => array(
			array(
				'value'      => '123',
				'item_label' => 'Measures',
			),
		),
	),
	'showcase'   => array(
		'showcase_items' => array(
			array(
				'image'          => $media,
				'record_heading' => 'Showcase item',
			),
		),
	),
	'faq'        => array(
		'anchor'    => 'answers',
		'faq_items' => array(
			array(
				'question' => 'Question one?',
				'answer'   => '<p>Answer one.</p>',
			),
			array(
				'question' => 'Question two?',
				'answer'   => '<p>Answer two.</p>',
			),
		),
	),
	'jump'       => array(
		'jump_nav_entries' => array(
			array(
				'label'  => 'Read answers',
				'anchor' => 'answers',
			),
		),
	),
	'library'    => array( 'block' => $pick( 'library' ) ),
	'posts'      => array(
		'source'         => 'post',
		'posts_per_page' => 2,
	),
	'form'       => array( 'form' => $pick( 'form' ) ),
	'search'     => array( 'intro' => '<p>Find something</p>' ),
	'embed'      => array(
		'embed_title' => 'Test player',
		'embed_url'   => 'https://vimeo.com/123456789',
	),
);
$flatten = static function ( $fields, $values, $prefix = '' ) use ( &$flatten ) {
	$data = array();
	foreach ( $fields as $field ) {
		if ( ! isset( $values[ $field['name'] ] ) ) {
			continue;
		}
		$value              = $values[ $field['name'] ];
		$key                = $prefix . $field['name'];
		$data[ '_' . $key ] = $field['key'];
		if ( 'repeater' === $field['type'] ) {
			$data[ $key ] = count( $value );
			foreach ( $value as $i => $child ) {
				$data += $flatten( $field['sub_fields'], $child, $key . '_' . $i . '_' );
			}
		} else {
			$data[ $key ] = $value;
		}
	}
	return $data;
};
$samples = array();
foreach ( $cases as $slug => $inputs ) {
	$data_fields      = $flatten( mrn_visual_catalog_fields( $slug ), $inputs + array( 'heading' => 'Test ' . $slug ) );
	$block_name       = 'acf/mrn-' . $slug;
	$samples[ $slug ] = array(
		'blockName'    => $block_name,
		'attrs'        => array(
			'name' => $block_name,
			'data' => $data_fields,
		),
		'innerBlocks'  => array(),
		'innerHTML'    => '',
		'innerContent' => array(),
	);
}

$expected = array(
	'basic'      => 'Some text',
	'grid'       => 'Test link',
	'slider'     => 'Slide two',
	'tabs'       => 'Next content',
	'comparison' => 'Earlier',
	'video'      => '123456789',
	'logos'      => '<img',
	'stats'      => 'Measures',
	'showcase'   => '<img',
	'faq'        => 'Answer two.',
	'jump'       => '#answers',
	'library'    => 'mrn-content-builder__row',
	'posts'      => 'mrn-content-list',
	'form'       => 'wpforms-form',
	'search'     => 'type="search"',
	'embed'      => 'title="Test player"',
);
foreach ( $samples as $slug => $sample ) {
	$markup = render_block( parse_blocks( serialize_block( $sample ) )[0] );
	if ( ! str_contains( $markup, $expected[ $slug ] ) || str_contains( $markup, 'mrn-visual-actions' ) || str_contains( $markup, 'mrn-visual-setup' ) ) {
		WP_CLI::error( 'Verify the rendered ' . $slug . ' section.' );
	}
}
foreach ( array(
	'form'    => 'form',
	'library' => 'block',
	'embed'   => 'embed_url',
) as $slug => $field ) {
	$invalid                            = $samples[ $slug ];
	$invalid['attrs']['data'][ $field ] = 'embed' === $slug ? 'https://example.org/embed' : $media;
	if ( '' !== trim( render_block( $invalid ) ) ) {
		WP_CLI::error( 'Unexpected output from invalid ' . $slug . ' selection.' );
	}
}
WP_CLI::success( sprintf( 'Covered %d content layouts. Checked %d additional renderers and invalid selections.', count( $allowed ), count( $samples ) ) );
