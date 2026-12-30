<?php
/**
 * Copy the seven About MRN sections into an independent Visual Editor draft.
 *
 * wp --user=<editor> eval-file scripts/content/20261229-visual-about.php [apply]
 * Dry run by default. Existing drafts and the original page are never updated.
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}
if ( 'local' !== wp_get_environment_type() || 'visual' !== basename( dirname( ABSPATH ) )
	|| 'visual.localhost' !== wp_parse_url( home_url(), PHP_URL_HOST )
	|| 'visual.localhost' !== wp_parse_url( site_url(), PHP_URL_HOST ) ) {
	WP_CLI::error( 'This draft can only be created on the isolated visual Local Hub clone.' );
}
$args = $args ?? array();
if ( ! current_user_can( 'edit_pages' ) || ( $args && array( 'apply' ) !== $args ) ) {
	WP_CLI::error( 'Use --user=<editor> with either no arguments or apply.' );
}

// The marker survives slug changes, editor revisions, publication and trash.
$slug   = 'mrn-visual-about-20261229';
$marker = '_mrn_visual_sample';
$query  = array(
	'post_type'   => 'page',
	'post_status' => array_values( get_post_stati() ),
	'numberposts' => 2,
	'fields'      => 'ids',
);
$marked = get_posts( $query + array( 'meta_key' => $marker, 'meta_value' => $slug ) );
$named  = get_posts( $query + array( 'name' => $slug ) );
if ( count( $marked ) > 1 || array_diff( $named, $marked ) ) {
	WP_CLI::error( 'Conflicting page slug or duplicate visual About marker. No changes made.' );
}
if ( $marked ) {
	WP_CLI::success( 'Preserved existing visual About page ' . $marked[0] . ' and all edits.' );
	return;
}

$source = get_page_by_path( 'about-mrn', OBJECT, array( 'page' ) );
if ( ! $source || 'publish' !== $source->post_status || ! current_user_can( 'read_post', $source->ID )
	|| '' !== trim( $source->post_content ) || get_post_meta( $source->ID, 'page_after_content_rows', true ) ) {
	WP_CLI::error( 'Expected the published builder-only About MRN page.' );
}
$read = static function ( $key ) use ( $source ) {
	$value = get_post_meta( $source->ID, $key, true );
	if ( '' === $value || null === $value || false === $value ) {
		WP_CLI::error( "Missing About MRN field $key." );
	}
	return $value;
};
$expect = static function ( $key, $expected ) use ( $read ) {
	if ( $read( $key ) !== $expected ) {
		WP_CLI::error( "Unexpected About MRN value at $key. Review the mapping." );
	}
};
$image = static function ( $key ) use ( $read ) {
	$id = absint( $read( $key ) );
	if ( ! wp_attachment_is_image( $id ) || ! is_readable( (string) get_attached_file( $id ) )
		|| ! trim( get_post_meta( $id, '_wp_attachment_image_alt', true ) ) ) {
		WP_CLI::error( "Missing attachment, image file or alt text for $key." );
	}
	return $id;
};
$plain = static function ( $key ) use ( $read ) {
	$value = preg_replace( '/<br\s*\/?>/i', ' ', $read( $key ) );
	if ( preg_match( '/<(?!\/?p>)/i', $value ) ) {
		WP_CLI::error( "Unexpected rich text at $key. Review before flattening." );
	}
	return sanitize_text_field( $value );
};

$statement = preg_replace( '/\s*<br\s*\/?>\s*/i', "\n", $read( 'page_content_rows_1_heading' ) );
$blocks    = array();
$append = static function ( $type, $fields ) use ( &$blocks ) {
	$name = 'acf/mrn-' . $type;
	if ( ! function_exists( 'acf_get_field' ) || ! WP_Block_Type_Registry::get_instance()->is_registered( $name ) ) {
		WP_CLI::error( "Activate ACF PRO and the visual block $name first." );
	}
	$data = array();
	foreach ( $fields as $field => $value ) {
		$leaf = preg_replace( '/^card_items_\d+_/', '', $field );
		$key  = "field_mrn_visual_{$type}_{$leaf}";
		$acf  = acf_get_field( $key );
		if ( ! $acf || $leaf !== $acf['name']
			|| ( in_array( $acf['type'], array( 'select', 'radio', 'button_group' ), true ) && ! isset( $acf['choices'][ $value ] ) ) ) {
			WP_CLI::error( "Review the field mapping for $key." );
		}
		$data[ $field ]       = 'wysiwyg' === $acf['type'] ? wp_kses_post( $value ) : $value;
		$data[ '_' . $field ] = $key;
	}
	$blocks[] = array(
		'blockName'    => $name,
		'attrs'        => array( 'name' => $name, 'data' => $data ),
		'innerBlocks'  => array(),
		'innerHTML'    => '',
		'innerContent' => array(),
	);
	WP_CLI::log( 'Mapped section ' . count( $blocks ) . ' to ' . $name . '.' );
};

$expect( 'page_hero_rows', array( 'basic_block' ) );
$expect( 'page_content_rows', array( 'image_content', 'body_text', 'two_column_split', 'card', 'two_column_split', 'two_column_split' ) );
$append(
	'hero',
	array(
		'heading'      => $plain( 'page_hero_rows_0_heading' ),
		'copy'         => $plain( 'page_hero_rows_0_content' ),
		'format'       => 'plain',
		'presentation' => 'intro',
	)
);
$append( 'image', array( 'image' => $image( 'page_content_rows_0_image' ), 'presentation' => 'framed' ) );
$append(
	'body',
	array(
		'heading'      => sanitize_textarea_field( $statement ),
		'copy'         => $plain( 'page_content_rows_1_body_text' ),
		'format'       => 'plain',
		'presentation' => 'statement',
	)
);

$expect( 'page_content_rows_2_left_column_rows', array( 'body_text' ) );
$expect( 'page_content_rows_2_right_column_rows', array( 'body_text' ) );
$append(
	'split',
	array(
		'profile' => 'statement',
		'reverse' => 0,
		'heading' => $plain( 'page_content_rows_2_left_column_rows_0_heading' ),
		'content' => $read( 'page_content_rows_2_left_column_rows_0_body_text' ),
		'list'    => $read( 'page_content_rows_2_right_column_rows_0_body_text' ),
	)
);

$expect( 'page_content_rows_3_card_items', '3' );
$cards = array(
	'heading'      => $plain( 'page_content_rows_3_heading' ),
	'presentation' => 'overlay',
	'card_items'   => 3,
);
for ( $i = 0; $i < 3; $i++ ) {
	$prefix = "page_content_rows_3_card_items_{$i}";
	$expect( $prefix . '_card_rows', array( 'body_text' ) );
	$cards[ "card_items_{$i}_image" ]       = $image( $prefix . '_image' );
	$cards[ "card_items_{$i}_title" ]       = $plain( $prefix . '_card_rows_0_heading' );
	$cards[ "card_items_{$i}_description" ] = $plain( $prefix . '_card_rows_0_body_text' );
}
$append( 'cards', $cards );

foreach ( array( 4, 5 ) as $index ) {
	$prefix = "page_content_rows_{$index}";
	$expect( $prefix . '_left_column_rows', array( 'image_content' ) );
	$expect( $prefix . '_right_column_rows', array( 'body_text' ) );
	$heading = $prefix . '_right_column_rows_0_heading';
	$append(
		'split',
		array(
			'profile' => 'image-copy',
			'reverse' => (int) ( 'reverse' === get_post_meta( $source->ID, $prefix . '_split_column_order', true ) ),
			'heading' => get_post_meta( $source->ID, $heading, true ) ? $plain( $heading ) : '',
			'content' => $read( $prefix . '_right_column_rows_0_body_text' ),
			'image'   => $image( $prefix . '_left_column_rows_0_image' ),
		)
	);
}

WP_CLI::log( 'Reusing six Media Library images and their alt text. Statement heading retains its line breaks. Hero, body and card paragraphs become plain text. Layouts use visual presets.' );
if ( ! $args ) {
	WP_CLI::success( 'Dry run. Seven sections ready. No changes made.' );
	return;
}

$id = wp_insert_post(
	wp_slash(
		array(
			'post_type'    => 'page',
			'post_status'  => 'draft',
			'post_name'    => $slug,
			'post_title'   => 'Visual draft — ' . $source->post_title,
			'post_content' => serialize_blocks( $blocks ),
			'meta_input'   => array( $marker => $slug, '_mrn_visual_editor' => '1' ),
		)
	),
	true
);
if ( is_wp_error( $id ) ) {
	WP_CLI::error( $id->get_error_message() );
}
$saved = parse_blocks( get_post_field( 'post_content', $id, 'raw' ) );
if ( 'draft' !== get_post_status( $id ) || $slug !== get_post_meta( $id, $marker, true )
	|| '1' !== get_post_meta( $id, '_mrn_visual_editor', true )
	|| array_column( $blocks, 'blockName' ) !== array_column( $saved, 'blockName' )
	|| array_column( $blocks, 'attrs' ) !== array_column( $saved, 'attrs' ) ) {
	WP_CLI::error( "Inspect visual draft $id. Saved fields did not match. No further writes attempted." );
}
WP_CLI::success( "Verified seven sections in About MRN visual draft $id. " . get_edit_post_link( $id, 'raw' ) );
