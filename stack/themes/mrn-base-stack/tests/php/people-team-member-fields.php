<?php
/** Standalone check: a Stack Team Member shows its Job Title and Hover Video on People cards; no WordPress state or writes. */
class WP_Post { public $ID; public $post_type; public function __construct( $id, $type ) { $this->ID = $id; $this->post_type = $type; } }
$GLOBALS['mrn_test_meta'] = array(
	1 => array( 'team_member_position' => 'Owner & Creative Director', 'team_member_hover_video' => 'https://example.test/kyle.mp4' ),
	2 => array( 'team_member_position' => 'Job Title', 'designation' => 'Own designation', 'team_member_hover_video' => 'https://example.test/stack.mp4', 'hover_video' => 'https://example.test/own.mp4' ),
	3 => array( 'team_member_position' => 'Not a team member', 'team_member_hover_video' => 'https://example.test/other.mp4' ),
	4 => array( 'team_member_position' => 'No clip', 'designation' => '   ' ),
);
function get_field( $name, $id ) { return $GLOBALS['mrn_test_meta'][ $id ][ $name ] ?? null; }
function apply_filters( $hook, $value ) { return $value; }
function esc_html( $value ) { return htmlspecialchars( (string) $value, ENT_QUOTES, 'UTF-8' ); }
require_once dirname( __DIR__, 2 ) . '/inc/builder/presentation.php';
$checks = array();
$expect = static function ( $ok, $label ) use ( &$checks ) { if ( ! $ok ) { throw new RuntimeException( esc_html( $label ) ); } $checks[] = $label; };
$data   = static function ( $id, $type, $profile = 'people' ) { return mrn_base_stack_get_record_presentation_data( new WP_Post( $id, $type ), $profile ); };
$expect( 'Owner & Creative Director' === $data( 1, 'team_member' )['designation'], 'A team member without a designation shows its Job Title' );
$expect( 'https://example.test/kyle.mp4' === $data( 1, 'team_member' )['hover_video'], 'A team member without a hover_video plays its Hover Video' );
$expect( 'Own designation' === $data( 2, 'team_member' )['designation'], 'A designation already set wins' );
$expect( 'https://example.test/own.mp4' === $data( 2, 'team_member' )['hover_video'], 'A hover_video already set wins' );
$expect( 'No clip' === $data( 4, 'team_member' )['designation'], 'A blank designation falls back to Job Title' );
$expect( null === $data( 4, 'team_member' )['hover_video'], 'A team member without a clip has none' );
$expect( null === $data( 3, 'mrn_team' )['designation'] && null === $data( 3, 'mrn_team' )['hover_video'], 'Other post types are unchanged' );
$expect( ! isset( $data( 1, 'team_member', 'comparisons' )['designation'] ), 'Comparisons are unchanged' );
echo json_encode( array( 'result' => 'passed', 'count' => count( $checks ), 'checks' => $checks ), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) . PHP_EOL;
