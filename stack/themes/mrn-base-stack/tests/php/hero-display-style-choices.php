<?php
// phpcs:ignoreFile -- Standalone WordPress/ACF stub harness for the Hero Display Style choices.
/**
 * A Basic hero renders with the Hero's looks, so its editor Display Style must offer them. Before 1.6.22 the cloned
 * layout offered the Content Basic layout's choices, and an editor save reset a Hero look to Default.
 *
 * Run with:
 * php stack/themes/mrn-base-stack/tests/php/hero-display-style-choices.php
 *
 * @package mrn-base-stack
 */

define( 'ABSPATH', __DIR__ . '/' );

$GLOBALS['mrn_hero_look_test_filters'] = array();
$GLOBALS['mrn_hero_look_test_fields']  = array();
$GLOBALS['mrn_hero_look_test_admin']   = false;
$GLOBALS['mrn_hero_look_test_ajax']    = true;
$GLOBALS['mrn_hero_look_test_posts']   = array(
	array(
		'ID'        => 101,
		'post_title' => 'Reusable Alpha',
		'post_type'  => 'mrn_reusable_basic',
		'post_status' => 'publish',
	),
	array(
		'ID'        => 102,
		'post_title' => 'Reusable Draft',
		'post_type'  => 'mrn_reusable_basic',
		'post_status' => 'draft',
	),
);

function add_filter( $hook_name, $callback, $priority = 10, $accepted_args = 1 ) {
	$GLOBALS['mrn_hero_look_test_filters'][ $hook_name ][ $priority ][] = array(
		'callback'      => $callback,
		'accepted_args' => $accepted_args,
	);
}

function add_action( $hook_name, $callback, $priority = 10, $accepted_args = 1 ) {
	add_filter( $hook_name, $callback, $priority, $accepted_args );
}

function apply_filters( $hook_name, $value, ...$args ) {
	if ( empty( $GLOBALS['mrn_hero_look_test_filters'][ $hook_name ] ) ) {
		return $value;
	}

	ksort( $GLOBALS['mrn_hero_look_test_filters'][ $hook_name ] );
	foreach ( $GLOBALS['mrn_hero_look_test_filters'][ $hook_name ] as $callbacks ) {
		foreach ( $callbacks as $registered ) {
			$callback_args = array_merge( array( $value ), array_slice( $args, 0, max( 0, $registered['accepted_args'] - 1 ) ) );
			$value         = call_user_func_array( $registered['callback'], $callback_args );
		}
	}

	return $value;
}

function sanitize_key( $key ) {
	$key = strtolower( (string) $key );
	$key = preg_replace( '/[^a-z0-9_\-]/', '', $key );

	return is_string( $key ) ? $key : '';
}

function sanitize_text_field( $value ) {
	return trim( (string) $value );
}

function wp_unslash( $value ) {
	return $value;
}

function wp_doing_ajax() {
	return $GLOBALS['mrn_hero_look_test_ajax'];
}

function is_admin() {
	return $GLOBALS['mrn_hero_look_test_admin'];
}

function __( $text, $domain = '' ) {
	return $text;
}

function sanitize_title( $text ) {
	return sanitize_key( str_replace( ' ', '-', $text ) );
}

function absint( $value ) {
	return abs( (int) $value );
}

function mrn_base_stack_get_builder_layout_allowlist_post_id() {
	return 64;
}

function mrn_base_stack_get_builder_layout_allowlist_used_layout_names( $post_id, $field_name ) {
	return array( 'legacy_saved_row' );
}

function acf_add_local_field( $field, $prepared = false ) {
	unset( $prepared );

	if ( ! is_array( $field ) || empty( $field['key'] ) ) {
		return;
	}

	$GLOBALS['mrn_hero_look_test_fields'][ $field['key'] ] = $field;

	foreach ( array( 'sub_fields', 'fields' ) as $child_key ) {
		foreach ( (array) ( $field[ $child_key ] ?? array() ) as $child_field ) {
			acf_add_local_field( $child_field );
		}
	}

	foreach ( (array) ( $field['layouts'] ?? array() ) as $layout ) {
		foreach ( (array) ( $layout['sub_fields'] ?? array() ) as $sub_field ) {
			acf_add_local_field( $sub_field );
		}
	}
}

function acf_get_local_field( $key ) {
	return $GLOBALS['mrn_hero_look_test_fields'][ $key ] ?? false;
}

function acf_get_field( $key ) {
	return acf_get_local_field( $key );
}

function mrn_hero_look_test_assert( $condition, $message ) {
	if ( $condition ) {
		return;
	}

	fwrite( STDERR, "FAIL: {$message}\n" );
	exit( 1 );
}


$source_field = array(
	'key'     => 'field_mrn_page_content_rows',
	'name'    => 'page_content_rows',
	'type'    => 'flexible_content',
	'layouts' => array(
		'layout_mrn_basic_block'      => array(
			'key'        => 'layout_mrn_basic_block',
			'name'       => 'basic_block',
			'sub_fields' => array(
				array( 'key' => 'field_mrn_basic_heading', 'name' => 'heading', 'type' => 'text' ),
				array( 'key' => 'field_mrn_basic_display_style', 'name' => 'display_style', 'type' => 'select', 'choices' => array( 'default' => 'Default' ), 'default_value' => 'default' ),
			),
		),
		'layout_mrn_two_column_split' => array(
			'key'        => 'layout_mrn_two_column_split',
			'name'       => 'two_column_split',
			'sub_fields' => array(
				array( 'key' => 'field_mrn_split_display_style', 'name' => 'display_style', 'type' => 'select', 'choices' => array( 'default' => 'Default', 'split-wide' => 'Wide Split' ), 'default_value' => 'default' ),
			),
		),
	),
);
$GLOBALS['mrn_hero_look_test_fields'][ $source_field['key'] ] = $source_field;
foreach ( $source_field['layouts'] as $source_layout ) {
	foreach ( $source_layout['sub_fields'] as $source_sub_field ) {
		acf_add_local_field( $source_sub_field );
	}
}

// A theme registers looks for the Hero, as a site child theme does.
add_filter(
	'mrn_base_stack_display_styles',
	static function ( $styles ) {
		$styles['hero-home']  = array( 'entity_type' => 'builder_layout', 'entity_subtype' => 'hero', 'label' => 'Home Hero', 'display_modes' => array( '*' ) );
		$styles['basic-band'] = array( 'entity_type' => 'builder_layout', 'entity_subtype' => 'basic_block', 'label' => 'Basic Band', 'display_modes' => array( '*' ) );
		return $styles;
	}
);

require_once __DIR__ . '/../../inc/builder/acf-field-finalization.php';
require_once __DIR__ . '/../../inc/display-styles.php';
require_once __DIR__ . '/../../inc/builder/helpers.php';
require_once __DIR__ . '/../../inc/builder/hero-frame.php';

$hero_choices = mrn_base_stack_get_builder_layout_display_style_choices( 'hero' );
mrn_hero_look_test_assert( isset( $hero_choices['default'], $hero_choices['hero-home'] ), 'The registry offers Default and the theme look for the Hero.' );

$layouts = array_column( mrn_base_stack_get_hero_builder_layouts(), null, 'name' );
mrn_hero_look_test_assert( isset( $layouts['basic_block'], $layouts['two_column_split'] ), 'Both Hero layouts are cloned.' );

$basic_style = array_values( array_filter( $layouts['basic_block']['sub_fields'], static function ( $field ) { return 'display_style' === ( $field['name'] ?? '' ); } ) );
mrn_hero_look_test_assert( 1 === count( $basic_style ), 'The Basic hero has one Display Style field.' );
mrn_hero_look_test_assert( $hero_choices === $basic_style[0]['choices'], 'The Basic hero Display Style offers exactly the Hero looks, so a saved Hero look survives an editor save.' );
mrn_hero_look_test_assert( ! isset( $basic_style[0]['choices']['basic-band'] ), 'Content Basic looks, which the Hero never renders, are not offered on the Hero.' );
mrn_hero_look_test_assert( 'default' === $basic_style[0]['default_value'], 'A new Basic hero starts on Default.' );
mrn_hero_look_test_assert( 0 === strpos( $basic_style[0]['key'], 'field_mrn_hero_' ), 'The Hero field keeps its own cloned key.' );

$split_style = array_values( array_filter( $layouts['two_column_split']['sub_fields'], static function ( $field ) { return 'display_style' === ( $field['name'] ?? '' ); } ) );
mrn_hero_look_test_assert( isset( $split_style[0]['choices']['split-wide'] ) && ! isset( $split_style[0]['choices']['hero-home'] ), 'A Split hero keeps its own Split looks; it renders through the Split template.' );

$content = acf_get_field( 'field_mrn_basic_display_style' );
mrn_hero_look_test_assert( array( 'default' => 'Default' ) === $content['choices'], 'The Content Basic layout field is not changed by the Hero clone.' );

$again = mrn_base_stack_use_hero_display_styles_on_layout( $layouts['basic_block'] );
mrn_hero_look_test_assert( $again === $layouts['basic_block'], 'Applying the Hero choices again changes nothing.' );

echo "PASS: hero-display-style-choices\n";
