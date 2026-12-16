<?php
/** Dashboard and Entries asset boundaries without loading WordPress. */
define( 'ABSPATH', __DIR__ );
$actions = array();
$scope = '';
$chart = false;
$assets = array();
function add_action( $name, $callback, $priority = 10 ) { $GLOBALS['actions'][ $name ][] = $callback; }
function add_filter( $name, $callback ) {}
function mrn_admin_ui_modern_screen() { return $GLOBALS['scope']; }
function wp_script_is( $name, $state ) { return $GLOBALS['chart']; }
function content_url( $path ) { return 'https://fixture.localhost/wp-content/' . $path; }
function wp_enqueue_style( $name, $url, $deps, $version ) { $GLOBALS['assets']['style'][ $name ] = array( $url, $deps ); }
function wp_enqueue_script( $name, $url, $deps, $version, $footer ) { $GLOBALS['assets']['script'][ $name ] = array( $url, $deps, $footer ); }
function wp_localize_script( $name, $object, $values ) {}
function __( $value, $domain ) { return $value; }
require dirname( __DIR__ ) . '/page-header.php';
$enqueue = $actions['admin_enqueue_scripts'][0];
foreach ( array( '', 'list', 'settings', 'dashboard', 'wpforms-entries' ) as $scope ) {
 foreach ( array( false, true ) as $chart ) {
  $assets = array();
  $enqueue();
  $eligible = in_array( $scope, array( 'dashboard', 'wpforms-entries' ), true );
  if ( ! $eligible && $assets ) { throw new RuntimeException( 'Assets leaked outside qualified screens' ); }
  if ( $eligible ) {
   $name = 'dashboard' === $scope ? 'mrn-dashboard-widgets' : 'mrn-wpforms-entries';
   if ( ! isset( $assets['style'][ $name ] ) ) { throw new RuntimeException( 'Screen stylesheet missing' ); }
   if ( (bool) ( $assets['script'] ?? array() ) !== $chart ) { throw new RuntimeException( 'Chart dependency boundary failed' ); }
   if ( $chart && $assets['script']['mrn-wpforms-entries'][1] !== array( 'wpforms-chart' ) ) { throw new RuntimeException( 'Vendor chart dependency lost' ); }
  }
 }
}
echo "PASS dashboard/Entries asset routing; unrelated screens and missing charts\n";
