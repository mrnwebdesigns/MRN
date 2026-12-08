<?php
/** Asset ownership and native initialization hook contracts. */
define( 'ABSPATH', __DIR__ );
$actions = array(); $filters = array(); $enabled = true; $workspace = true; $scope = ''; $assets = array();
function add_action( $name, $callback, $priority = 10 ) { $GLOBALS['actions'][ $name ][] = $callback; }
function add_filter( $name, $callback ) { $GLOBALS['filters'][ $name ] = $callback; }
function mrn_admin_appearance_enabled() { return $GLOBALS['enabled']; }
function mrn_editor_experience_screen() { return $GLOBALS['workspace']; }
function mrn_admin_ui_modern_screen() { return $GLOBALS['scope']; }
function content_url( $path ) { return 'https://fixture.localhost/wp-content/' . $path; }
function add_query_arg( $name, $value, $url ) { return $url . '?' . $name . '=' . $value; }
function wp_enqueue_style( $name, $url, $deps, $ver ) { $GLOBALS['assets']['style'] = $name; }
function wp_register_script( $name, $url, $deps, $ver, $footer ) { $GLOBALS['assets']['script'] = $name; }
function wp_localize_script( $name, $object, $value ) { $GLOBALS['assets']['config'] = $value; }
function wp_print_scripts( $name ) { $GLOBALS['assets']['printed'] = $name; }
require dirname( __DIR__ ) . '/editor-appearance.php';
foreach ( array( false, true ) as $enabled ) {
 foreach ( array( false, true ) as $workspace ) {
  foreach ( array( '', 'settings', 'list', 'wpforms-entries' ) as $scope ) {
   $assets = array(); $eligible = $enabled && ( $workspace || 'settings' === $scope );
   $actions['admin_enqueue_scripts'][0]();
   $actions['wp_tiny_mce_init'][0]();
   $actions['print_default_editor_scripts'][0]();
   if ( $eligible !== (bool) $assets ) { throw new RuntimeException( 'Editor assets escaped their screen boundary' ); }
   if ( $eligible && ( ! isset( $assets['printed'] ) || strpos( $assets['config']['contentCss'], 'editor-content.css?ver=' ) === false ) ) { throw new RuntimeException( 'Native initialization route missing' ); }
   $classes = $filters['admin_body_class']( 'native' );
   if ( $eligible !== ( strpos( $classes, 'mrn-editor-appearance' ) !== false ) ) { throw new RuntimeException( 'Editor body class mismatch' ); }
  }
 }
}
echo "PASS native/ACF editor boundaries, disabled pilot, existing and dynamic initialization\n";
