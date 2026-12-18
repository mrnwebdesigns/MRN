<?php
// phpcs:ignoreFile -- Standalone WordPress stub harness for the header button, footer CTA, email, menu heading and signup contract.
/**
 * Verify the Header/Footer button, call to action, email and signup helpers and layout items.
 *
 * @package mrn-base-stack
 */

define( 'ABSPATH', __DIR__ );
define( 'WPINC', 'wp-includes' );
define( 'WP_CONTENT_DIR', __DIR__ );

$GLOBALS['mrn_hf_parts_fields']     = array();
$GLOBALS['mrn_hf_parts_shortcodes'] = array( 'newsletter_form' );

function add_action( $hook_name, $callback, $priority = 10, $accepted_args = 1 ) {
	return true;
}

function add_filter( $hook_name, $callback, $priority = 10, $accepted_args = 1 ) {
	return true;
}

function __( $text, $domain = 'default' ) {
	return $text;
}

function sanitize_key( $key ) {
	return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $key ) );
}

function absint( $value ) {
	return abs( (int) $value );
}

function wp_strip_all_tags( $text ) {
	return trim( strip_tags( (string) $text ) );
}

function esc_attr( $text ) {
	return htmlspecialchars( (string) $text, ENT_QUOTES );
}

function esc_html( $text ) {
	return htmlspecialchars( (string) $text, ENT_QUOTES );
}

function esc_url( $url ) {
	$url = (string) $url;
	return preg_match( '#^(https?:|mailto:|tel:|/)#i', $url ) ? htmlspecialchars( $url, ENT_QUOTES ) : '';
}

function sanitize_text_field( $value ) {
	return trim( strip_tags( (string) $value ) );
}

function sanitize_email( $email ) {
	return preg_replace( '/[^a-zA-Z0-9@._+\-]/', '', (string) $email );
}

function is_email( $email ) {
	return false !== filter_var( $email, FILTER_VALIDATE_EMAIL );
}

function get_field( $name, $post_id = false ) {
	return $GLOBALS['mrn_hf_parts_fields'][ $name ] ?? null;
}

function mrn_site_colors_get_all() {
	return array();
}

function mrn_site_colors_normalize_slug( $value ) {
	return (string) $value;
}

function wp_parse_args( $args, $defaults = array() ) {
	return array_merge( $defaults, (array) $args );
}

function get_option( $name, $default = false ) {
	return $default;
}

function wp_date( $format ) {
	check( 'Y' === $format, 'Copyright uses the WordPress site year.' );
	return '2042';
}

function get_bloginfo( $name ) {
	return 'Example Company';
}

function shortcode_exists( $tag ) {
	return in_array( $tag, $GLOBALS['mrn_hf_parts_shortcodes'], true );
}

function do_shortcode( $content ) {
	return '<form class="rendered">' . $content . '</form>';
}

function check( $condition, $message ) {
	if ( $condition ) {
		return;
	}

	fwrite( STDERR, "FAIL: {$message}\n" );
	exit( 1 );
}

require dirname( __DIR__, 2 ) . '/inc/theme-options.php';
require dirname( __DIR__, 2 ) . '/inc/template-tags.php';

// Layout items and their toggles.
$header_items = mrn_base_stack_get_theme_header_footer_layout_items( 'header' );
$footer_items = mrn_base_stack_get_theme_header_footer_layout_items( 'footer' );
check( isset( $header_items['header_cta'] ), 'The header offers a Header Button layout item.' );
foreach ( array( 'footer_cta', 'business_email', 'footer_signup' ) as $item ) {
	check( isset( $footer_items[ $item ] ), "The footer offers the {$item} layout item." );
}
$header_toggles = mrn_base_stack_get_theme_header_footer_layout_item_toggle_fields( 'header' );
$footer_toggles = mrn_base_stack_get_theme_header_footer_layout_item_toggle_fields( 'footer' );
check( 'header_show_cta' === $header_toggles['header_cta'], 'The Header Button follows its toggle.' );
check( 'footer_show_cta' === $footer_toggles['footer_cta'], 'The footer call to action follows its toggle.' );
check( 'footer_show_business_email' === $footer_toggles['business_email'], 'The footer email follows its toggle.' );
check( 'footer_show_signup' === $footer_toggles['footer_signup'], 'The footer signup form follows its toggle.' );

// The footer logo stays on for sites that never saved the hide switch.
check( true === mrn_base_stack_is_theme_header_footer_layout_item_enabled( 'footer', 'footer_brand' ), 'The footer logo shows when the hide switch was never saved.' );
$GLOBALS['mrn_hf_parts_fields']['footer_hide_brand'] = true;
check( false === mrn_base_stack_is_theme_header_footer_layout_item_enabled( 'footer', 'footer_brand' ), 'The hide switch removes the footer logo.' );
check( false === mrn_base_stack_is_theme_header_footer_layout_item_enabled( 'footer', 'footer_brand', array( 'footer_hide_brand' => true ) ), 'The hide switch works from an options payload.' );
unset( $GLOBALS['mrn_hf_parts_fields']['footer_hide_brand'] );
check( false === mrn_base_stack_is_theme_header_footer_layout_item_enabled( 'footer', 'footer_cta' ), 'New footer items stay off until switched on.' );

// Existing default order keeps its items first, so stored layouts are unchanged.
$footer_order = mrn_base_stack_get_default_theme_header_footer_layout_order( 'footer' );
check( 'copyright' === $footer_order[12] && 'footer_cta' === $footer_order[13], 'New footer items append after the existing defaults.' );

// The default grids place every item without overlap.
foreach ( array( 'header', 'footer' ) as $section ) {
	$grid     = mrn_base_stack_normalize_theme_header_footer_layout_grid( array(), $section );
	$occupied = array();
	foreach ( $grid['items'] as $key => $item ) {
		for ( $c = $item['column']; $c < $item['column'] + $item['columnSpan']; $c++ ) {
			$cell = $item['row'] . ':' . $c;
			check( ! isset( $occupied[ $cell ] ), "{$section} default grid item {$key} does not overlap {$cell}." );
			$occupied[ $cell ] = $key;
		}
	}
	check( count( $grid['items'] ) === count( mrn_base_stack_get_theme_header_footer_layout_items( $section ) ), "{$section} default grid places every item." );
}

// Primary navigation must be explicitly placed on an enabled header grid.
check( isset( $header_items['primary_menu'] ), 'The header grid offers a Primary Menu item.' );
check( ! in_array( 'primary_menu', mrn_base_stack_get_default_theme_header_footer_layout_order( 'header' ), true ), 'The non-grid sort order excludes the Primary Menu.' );
$legacy_grid = mrn_base_stack_get_theme_header_footer_layout_grid( 'header' );
check( ! isset( $legacy_grid['items']['primary_menu'] ), 'Existing grids do not get a Primary Menu item.' );
$GLOBALS['mrn_hf_parts_fields']['header_place_primary_menu'] = true;
check( $legacy_grid === mrn_base_stack_get_theme_header_footer_layout_grid( 'header' ), 'An enabled menu without a saved placement does not alter the grid.' );
$primary_placement = array( 'row' => 2, 'column' => 2, 'columnSpan' => 2 );
$placed_grid = $legacy_grid;
$placed_grid['items']['primary_menu'] = $primary_placement;
$GLOBALS['mrn_hf_parts_fields']['header_layout_grid'] = json_encode( $placed_grid );
check( $primary_placement === mrn_base_stack_get_theme_header_footer_layout_grid( 'header' )['items']['primary_menu'], 'The grid honors the saved Primary Menu position and span.' );
$GLOBALS['mrn_hf_parts_fields']['header_place_primary_menu'] = false;
check( $legacy_grid === mrn_base_stack_get_theme_header_footer_layout_grid( 'header' ), 'Disabling placement restores the legacy grid.' );

// Google Maps opt-in and URL encoding.
$address_lines = array( '15 Example St & Plaza', 'Suite #5', 'Montréal, QC' );
check( '' === mrn_base_stack_get_business_address_map_url( $address_lines ), 'Addresses are plain text by default.' );
$GLOBALS['mrn_hf_parts_fields']['address_link_to_maps'] = true;
check( '' === mrn_base_stack_get_business_address_map_url( array( ' ' ) ), 'An empty address does not link to Maps.' );
check(
	'https://www.google.com/maps/search/?api=1&query=15%20Example%20St%20%26%20Plaza%2C%20Suite%20%235%2C%20Montr%C3%A9al%2C%20QC' === mrn_base_stack_get_business_address_map_url( $address_lines ),
	'The search URL encodes all formatted address lines.'
);

// Custom copyright with and without the placeholder and the original fallback.
check( 'Copyright 2042 Example Company. All rights reserved.' === mrn_base_stack_get_footer_copyright_text(), 'The default copyright still uses the site name and year.' );
$GLOBALS['mrn_hf_parts_fields']['footer_copyright_text'] = '© 2001 Example Company';
check( '© 2001 Example Company' === mrn_base_stack_get_footer_copyright_text(), 'Existing literal copyright text is retained.' );
$GLOBALS['mrn_hf_parts_fields']['footer_copyright_text'] = '© {year} <Example Company> [{year}]';
check( '© 2042 &lt;Example Company&gt; [2042]' === esc_html( mrn_base_stack_get_footer_copyright_text() ), 'Every placeholder resolves to the site year and output is still escaped.' );

// Links.
check( array() === mrn_base_stack_normalize_theme_header_footer_link( null ), 'A missing link normalizes to empty.' );
check( array() === mrn_base_stack_normalize_theme_header_footer_link( array( 'url' => '/contact/', 'title' => '  ' ) ), 'A link without a title renders nothing.' );
check( array() === mrn_base_stack_normalize_theme_header_footer_link( array( 'url' => '', 'title' => 'Contact' ) ), 'A link without a URL renders nothing.' );
$link = mrn_base_stack_normalize_theme_header_footer_link( array( 'url' => '/contact/', 'title' => '<b>Contact</b> Us', 'target' => '_blank' ) );
check( array( 'url' => '/contact/', 'title' => 'Contact Us', 'target' => '_blank' ) === $link, 'A link keeps URL, plain title and a new-tab target.' );
$markup = mrn_base_stack_get_theme_header_footer_link_markup( $link, 'mrn-site-header__cta-link' );
check( '<a class="mrn-site-header__cta-link" href="/contact/" target="_blank" rel="noopener">Contact Us</a>' === $markup, 'A new-tab button carries rel=noopener.' );
check( '' === mrn_base_stack_get_theme_header_footer_link_markup( array( 'url' => 'javascript:alert(1)', 'title' => 'x' ), 'c' ) || false === strpos( mrn_base_stack_get_theme_header_footer_link_markup( array( 'url' => 'javascript:alert(1)', 'title' => 'x' ), 'c' ), 'javascript' ), 'Unsafe URLs are not output.' );
$same_tab = mrn_base_stack_get_theme_header_footer_link_markup( mrn_base_stack_normalize_theme_header_footer_link( array( 'url' => '/a/', 'title' => 'A', 'target' => '' ) ), 'c' );
check( false === strpos( $same_tab, 'target=' ), 'A same-tab button has no target.' );

// Public email.
$GLOBALS['mrn_hf_parts_fields']['schema_email'] = 'not an email';
check( '' === mrn_base_stack_get_business_public_email(), 'An invalid Public Email renders nothing.' );
$GLOBALS['mrn_hf_parts_fields']['schema_email'] = 'hello@example.com';
check( 'hello@example.com' === mrn_base_stack_get_business_public_email(), 'A valid Public Email is returned.' );

// Signup shortcode.
check( '' === mrn_base_stack_get_footer_signup_markup( '' ), 'An empty signup shortcode renders nothing.' );
check( '' === mrn_base_stack_get_footer_signup_markup( '<script>alert(1)</script>' ), 'Text that is not a shortcode renders nothing.' );
check( '' === mrn_base_stack_get_footer_signup_markup( '[unknown_form id="1"]' ), 'A shortcode of an inactive plugin renders nothing.' );
check( '' === mrn_base_stack_get_footer_signup_markup( '[newsletter_form id="1"] [newsletter_form id="2"]' ), 'Only one shortcode is accepted.' );
check( '<form class="rendered">[newsletter_form id="1"]</form>' === mrn_base_stack_get_footer_signup_markup( ' [newsletter_form id="1"] ' ), 'A registered shortcode renders through do_shortcode.' );

echo "PASS: Header/Footer parts.\n";
