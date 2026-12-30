<?php
/**
 * Seed one editable sample draft on the isolated Local Hub visual clone.
 *
 * wp --user=<editor> eval-file scripts/content/20261229-visual-sample.php [apply]
 * No arguments previews the mapping. The optional repair-card-titles action accepts only an untouched v1 draft.
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}

if ( 'local' !== wp_get_environment_type() || 'visual' !== basename( dirname( ABSPATH ) )
	|| 'visual.localhost' !== wp_parse_url( home_url(), PHP_URL_HOST )
	|| 'visual.localhost' !== wp_parse_url( site_url(), PHP_URL_HOST ) ) {
	WP_CLI::error( 'Only the isolated visual Local Hub clone can run this sample.' );
}
$args = $args ?? array();
$repair_titles = array( 'repair-card-titles' ) === $args;
if ( ! current_user_can( 'edit_pages' ) || ( $args && array( 'apply' ) !== $args && ! $repair_titles ) ) {
	WP_CLI::error( 'Use --user=<editor> and either no arguments or apply.' );
}

// The marker survives title, slug, content and status changes, including trash.
$slug   = 'mrn-visual-sample-20261229';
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
	WP_CLI::error( 'Conflicting page slug or duplicate sample marker. No changes made.' );
}
if ( $marked && ! $repair_titles ) {
	WP_CLI::success( 'Sample already exists. Preserved page ' . $marked[0] . ' and all edits.' );
	return;
}

$source = static function ( $path ) {
	$page = get_page_by_path( $path, OBJECT, array( 'page' ) );
	if ( ! $page || 'publish' !== $page->post_status ) {
		WP_CLI::error( "Missing published source page $path." );
	}
	return $page->ID;
};
$home    = (int) get_option( 'page_on_front' );
$about   = $source( 'about-mrn' );
$design  = $source( 'graphic-design' );
$contact = $source( 'contact-us' );
if ( ! $home || 'page' !== get_post_type( $home ) || 'publish' !== get_post_status( $home ) ) {
	WP_CLI::error( 'A published static front page is required.' );
}

// Read only the audited ACF paths. Refuse layout changes or missing source values.
$read_row = static function ( $id, $field, $index, $layout, $names ) {
	$rows = get_post_meta( $id, $field, true );
	if ( ! is_array( $rows ) || ( $rows[ $index ] ?? null ) !== $layout ) {
		WP_CLI::error( "Expected $layout at page $id $field [$index]." );
	}
	$result = array();
	foreach ( $names as $name ) {
		$key   = "{$field}_{$index}_{$name}";
		$value = get_post_meta( $id, $key, true );
		if ( '' === $value || null === $value || false === $value ) {
			WP_CLI::error( "Missing page $id $key." );
		}
		$result[ $name ] = $value;
	}
	WP_CLI::log( "Page $id $field [$index] $layout — " . implode( ', ', $names ) );
	return $result;
};

$hero  = $read_row( $home, 'page_hero_rows', 0, 'basic_block', array( 'heading', 'content', 'links_0_link' ) );
$body  = $read_row( $about, 'page_content_rows', 1, 'body_text', array( 'heading', 'body_text' ) );
$image = $read_row( $design, 'page_hero_rows', 0, 'basic_block', array( 'heading', 'content', 'image' ) );
$cards = $read_row( $home, 'page_content_rows', 4, 'card', array( 'heading', 'card_items' ) );
$cta   = $read_row( $design, 'page_content_rows', 1, 'cta', array( 'heading', 'content', 'links_0_link' ) );

$image['image'] = absint( $image['image'] );
if ( ! wp_attachment_is_image( $image['image'] ) || ! is_file( (string) get_attached_file( $image['image'] ) )
	|| ! trim( get_post_meta( $image['image'], '_wp_attachment_image_alt', true ) ) ) {
	WP_CLI::error( 'Graphic design image, attachment file or alt text missing.' );
}

$button = static function ( $row ) use ( $contact ) {
	$link = $row['links_0_link'];
	if ( ! is_array( $link ) || empty( $link['title'] )
		|| '/contact-us' !== untrailingslashit( (string) wp_parse_url( $link['url'] ?? '', PHP_URL_PATH ) ) ) {
		WP_CLI::error( 'Expected an existing contact button.' );
	}
	unset( $row['links_0_link'] );
	$row['link'] = array(
		'title'  => sanitize_text_field( $link['title'] ),
		'url'    => get_permalink( $contact ),
		'target' => '',
	);
	return $row;
};

$cards['card_items'] = (int) $cards['card_items'];
if ( 3 !== $cards['card_items'] ) {
	WP_CLI::error( 'Expected three homepage feature cards.' );
}
$previous_titles = array();
for ( $i = 0; $i < $cards['card_items']; $i++ ) {
	$prefix = "card_items_{$i}_card_rows";
	$card   = $read_row( $home, 'page_content_rows', 4, 'card', array( $prefix, $prefix . '_0_heading', $prefix . '_0_content' ) );
	if ( array( 'cta' ) !== $card[ $prefix ] ) {
		WP_CLI::error( "Unexpected nested layout on card $i." );
	}
	$title = $card[ $prefix . '_0_heading' ];
	$previous_titles[ "card_items_{$i}_title" ] = sanitize_text_field( $title );
	$cards[ "card_items_{$i}_title" ] = sanitize_text_field( preg_replace( '/<br\s*\/?>/i', ' ', $title ) );
	$cards[ "card_items_{$i}_description" ] = sanitize_textarea_field( $card[ $prefix . '_0_content' ] );
}

$examples = array(
	'hero'  => $button( $hero ),
	'body'  => $body,
	'image' => $image,
	'cards' => $cards,
	'cta'   => $button( $cta ),
);
$blocks   = array();
foreach ( $examples as $type => $fields ) {
	$name = 'acf/mrn-' . $type;
	if ( ! function_exists( 'acf_get_field' ) || ! WP_Block_Type_Registry::get_instance()->is_registered( $name ) ) {
		WP_CLI::error( "Activate ACF PRO and register $name before generating the sample." );
	}
	$fields['heading'] = sanitize_text_field( preg_replace( '/<br\s*\/?>/i', ' ', $fields['heading'] ) );
	$data              = array();
	foreach ( $fields as $field => $value ) {
		$leaf = preg_replace( '/^card_items_\d+_/', '', $field );
		$key  = "field_mrn_visual_{$type}_{$leaf}";
		if ( ! acf_get_field( $key ) ) {
			WP_CLI::error( "Missing expected ACF field $key." );
		}
		$data[ $field ]       = in_array( $field, array( 'body_text', 'content' ), true ) ? wp_kses_post( $value ) : $value;
		$data[ '_' . $field ] = $key;
	}
	$blocks[] = array(
		'blockName'    => $name,
		'attrs'        => array( 'name' => $name, 'data' => $data ),
		'innerBlocks'  => array(),
		'innerHTML'    => '',
		'innerContent' => array(),
	);
}

WP_CLI::log( 'Sample only. All unlisted rows and fields are skipped, including layout settings, extra buttons, card links, animation and reusable sections. Headings and card copy become plain text.' );
if ( ! $args ) {
	WP_CLI::success( 'Dry run. Five blocks ready. No changes made.' );
	return;
}

if ( $repair_titles ) {
	$id = $marked[0] ?? 0;
	if ( ! $id || 'draft' !== get_post_status( $id ) || ! current_user_can( 'edit_post', $id )
		|| '1' !== get_post_meta( $id, '_mrn_visual_editor', true ) ) {
		WP_CLI::error( 'Expected an editable visual sample draft.' );
	}
	$current = get_post_field( 'post_content', $id, 'raw' );
	if ( serialize_blocks( $blocks ) === $current ) {
		WP_CLI::success( 'Card titles already match.' );
		return;
	}
	$original = $blocks;
	$original[3]['attrs']['data'] = array_replace( $original[3]['attrs']['data'], $previous_titles );
	if ( serialize_blocks( $original ) !== $current ) {
		WP_CLI::error( 'The sample has changed. Preserving all edits.' );
	}
	$id = wp_update_post( wp_slash( array( 'ID' => $id, 'post_content' => serialize_blocks( $blocks ) ) ), true );
} else {
	$id = wp_insert_post(
		wp_slash(
			array(
				'post_type'    => 'page',
				'post_status'  => 'draft',
				'post_name'    => $slug,
				'post_title'   => 'Visual editor sample — ' . get_the_title( $home ),
				'post_content' => serialize_blocks( $blocks ),
				'meta_input'   => array( $marker => $slug, '_mrn_visual_editor' => '1' ),
			)
		),
		true
	);
}
if ( is_wp_error( $id ) ) {
	WP_CLI::error( $id->get_error_message() );
}
$saved = parse_blocks( get_post_field( 'post_content', $id, 'raw' ) );
if ( 'draft' !== get_post_status( $id ) || $slug !== get_post_meta( $id, $marker, true )
	|| '1' !== get_post_meta( $id, '_mrn_visual_editor', true )
	|| array_column( $blocks, 'blockName' ) !== array_column( $saved, 'blockName' )
	|| array_column( $blocks, 'attrs' ) !== array_column( $saved, 'attrs' ) ) {
	WP_CLI::error( "Sample page $id requires inspection. Saved fields did not match. No further writes attempted." );
}
WP_CLI::success( "Verified visual draft $id with five verified blocks. " . get_edit_post_link( $id, 'raw' ) );
