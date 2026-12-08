<?php
// phpcs:ignoreFile -- Standalone WordPress boundary stubs; actual field, helper and renderer are executed.
/** Regression: Small-Screen Tabs "Swipe Cards" renders one copy of each panel with the cards breakpoint. */
function sanitize_key( $value ) { return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $value ) ); }
function sanitize_html_class( $value ) { return sanitize_key( $value ); }
function add_filter() {}
function add_action() {}
function apply_filters( $name, $value ) { return $value; }
function absint( $value ) { return abs( (int) $value ); }
function esc_attr( $value ) { return htmlspecialchars( (string) $value, ENT_QUOTES ); }
function esc_html( $value ) { return esc_attr( $value ); }
function esc_html__( $value ) { return $value; }
function __( $value ) { return $value; }
function wp_strip_all_tags( $value ) { return strip_tags( $value ); }
function wp_unique_id( $prefix ) { static $i = 0; return $prefix . ++$i; }
function wp_parse_args( $args, $defaults = array() ) { return array_merge( $defaults, $args ); }
function mrn_base_stack_render_builder_row( $row ) { echo '<div class="mrn-ui__text">' . esc_html( $row['copy'] ) . '</div>'; }

require dirname( __DIR__, 2 ) . '/inc/builder/helpers.php';
require_once dirname( __DIR__, 2 ) . '/inc/builder/tabs-frame.php';

$failures = array();
$check    = static function ( $ok, $message ) use ( &$failures ) { if ( ! $ok ) { $failures[] = $message; } };
$render   = static function ( array $row ) {
	$args = array( 'post_id' => 42, 'index' => 1, 'row' => $row );
	ob_start();
	include dirname( __DIR__, 2 ) . '/template-parts/builder/tabbed-layout.php';
	return ob_get_clean();
};
$tabs = array();
for ( $i = 1; $i <= 4; ++$i ) {
	$tabs[] = array( 'tab_label' => 'Client ' . $i, 'panel_rows' => array( array( 'acf_fc_layout' => 'body_text', 'copy' => 'Unique copy ' . $i ) ) );
}

$field = array_values( array_filter( mrn_base_stack_get_tabs_frame_fields( 'fixture' ), static function ( $f ) { return 'tab_mobile_behavior' === $f['name']; } ) )[0];
$check( isset( $field['choices']['cards'] ) && 'Swipe Cards' === $field['choices']['cards'], 'Small-Screen Tabs offers Swipe Cards' );
$check( '' === $field['default_value'] && 'Keep Tabs' === $field['choices'][''], 'Keep Tabs stays the default' );

$html = $render( array( 'tabs' => $tabs, 'tab_mobile_behavior' => 'cards', 'tab_switch_effect' => 'slide', 'equal_panel_heights' => 1 ) );
$check( false !== strpos( $html, 'data-mrn-tab-cards="767"' ) && false !== strpos( $html, 'has-tab-mobile-cards' ), 'Swipe Cards root carries the 767px cards breakpoint and class' );
$check( false === strpos( $html, '<details' ) && false === strpos( $html, 'data-mrn-tab-accordion' ), 'Swipe Cards renders no accordion drawers' );
$check( false === strpos( $html, 'splide' ) && false !== strpos( $html, 'mrn-tabbed-layout--transition-instant' ), 'Slide falls back to an instant switch, as with the accordion' );
$check( false !== strpos( $html, 'data-mrn-equal-panel-heights="false"' ), 'Equal panel heights are left to the card row' );
$check( 4 === substr_count( $html, 'role="tabpanel"' ) && 4 === substr_count( $html, 'role="tab"' ), 'Every panel keeps its tab and tabpanel markup for wide screens' );
$check( false === strpos( $html, ' hidden' ), 'No panel is hidden in the server markup, so cards show before JavaScript' );
$check( 4 === substr_count( $html, '<div class="mrn-tabbed-layout__card-head" aria-hidden="true">' ) && 1 === substr_count( $html, 'mrn-tabbed-layout__card-label">Client 3<' ), 'Each card repeats its tab label in a decorative card head' );
for ( $i = 1; $i <= 4; ++$i ) {
	$check( 1 === substr_count( $html, 'Unique copy ' . $i ), 'Panel ' . $i . ' content renders once' );
}

$fade = $render( array( 'tabs' => $tabs, 'tab_mobile_behavior' => 'cards', 'tab_switch_effect' => 'fade' ) );
$check( false !== strpos( $fade, 'mrn-tabbed-layout--transition-fade' ), 'A Fade switch is kept for the wide-screen tabs' );

$plain = $render( array( 'tabs' => $tabs, 'tab_switch_effect' => 'slide' ) );
$check( false === strpos( $plain, 'data-mrn-tab-cards' ) && false === strpos( $plain, 'has-tab-mobile-cards' ) && false === strpos( $plain, 'card-head' ) && false !== strpos( $plain, 'splide' ), 'Keep Tabs output is unchanged' );

$accordion = $render( array( 'tabs' => $tabs, 'tab_mobile_behavior' => 'accordion' ) );
$check( false === strpos( $accordion, 'data-mrn-tab-cards' ) && false === strpos( $accordion, 'card-head' ) && 4 === substr_count( $accordion, '<details' ), 'Accordion output is unchanged' );

if ( $failures ) {
	fwrite( STDERR, implode( "\n", $failures ) . "\n" );
	exit( 1 );
}
echo "Swipe Cards renders one copy of each panel with the cards breakpoint; Keep Tabs and Accordion are unchanged.\n";
