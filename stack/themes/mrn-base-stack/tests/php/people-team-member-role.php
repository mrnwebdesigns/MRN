<?php
/** Standalone check: a Stack Team Member shows its Job Title as the People role; no WordPress state or writes. */
class WP_Post { public $ID; public $post_type; public function __construct( $id, $type ) { $this->ID = $id; $this->post_type = $type; } }
$GLOBALS['mrn_test_meta'] = array(
	1 => array( 'team_member_position' => 'Owner & Creative Director' ),
	2 => array( 'team_member_position' => 'Job Title', 'designation' => 'Own designation' ),
	3 => array( 'team_member_position' => 'Not a team member' ),
);
function get_field( $name, $id ) { return $GLOBALS['mrn_test_meta'][ $id ][ $name ] ?? null; }
function apply_filters( $hook, $value ) { return $value; }
function esc_html( $value ) { return htmlspecialchars( (string) $value, ENT_QUOTES, 'UTF-8' ); }
require_once dirname( __DIR__, 2 ) . '/inc/builder/presentation.php';
$checks = array();
$expect = static function ( $ok, $label ) use ( &$checks ) { if ( ! $ok ) { throw new RuntimeException( esc_html( $label ) ); } $checks[] = $label; };
$expect( 'Owner & Creative Director' === mrn_base_stack_get_record_presentation_data( new WP_Post( 1, 'team_member' ), 'people' )['designation'], 'A team member without a designation shows its Job Title' );
$expect( 'Own designation' === mrn_base_stack_get_record_presentation_data( new WP_Post( 2, 'team_member' ), 'people' )['designation'], 'A designation already set wins' );
$expect( null === mrn_base_stack_get_record_presentation_data( new WP_Post( 3, 'mrn_team' ), 'people' )['designation'], 'Other post types are unchanged' );
$expect( ! isset( mrn_base_stack_get_record_presentation_data( new WP_Post( 1, 'team_member' ), 'comparisons' )['designation'] ), 'Comparisons are unchanged' );
echo json_encode( array( 'result' => 'passed', 'count' => count( $checks ), 'checks' => $checks ), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) . PHP_EOL;
