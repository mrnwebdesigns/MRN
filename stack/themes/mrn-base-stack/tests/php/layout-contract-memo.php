<?php
// phpcs:ignoreFile -- Standalone WordPress stub harness; real builder definitions are compared on the local fixture.
/**
 * The primary-layout field contract reuses a layout's result for the rest of
 * the request. A reused result must equal a fresh build, different layouts
 * must not share results, and fields that cannot be serialized must still be
 * built.
 *
 * Run with:
 * php stack/themes/mrn-base-stack/tests/php/layout-contract-memo.php
 *
 * @package mrn-base-stack
 */

define( 'ABSPATH', __DIR__ );

function sanitize_key( $value ) {
	return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $value ) );
}

function sanitize_title( $value ) {
	$value = strtolower( trim( (string) $value ) );
	$value = preg_replace( '/[^a-z0-9_\-]+/', '-', $value );

	return trim( (string) $value, '-' );
}

function sanitize_html_class( $value ) {
	return preg_replace( '/[^A-Za-z0-9_\-]/', '', (string) $value );
}

function add_filter( $hook_name, $callback, $priority = 10, $accepted_args = 1 ) {
	return true;
}

function add_action( $hook_name, $callback, $priority = 10, $accepted_args = 1 ) {
	return true;
}

function apply_filters( $hook_name, $value, ...$args ) {
	return $value;
}

function __( $text, $domain = '' ) {
	return $text;
}

function absint( $value ) {
	return abs( (int) $value );
}

function sanitize_text_field( $value ) {
	return trim( strip_tags( (string) $value ) );
}

function esc_html__( $text, $domain = '' ) {
	return $text;
}

function wp_parse_args( $args, $defaults = array() ) {
	return array_merge( (array) $defaults, (array) $args );
}

require_once __DIR__ . '/../../inc/builder/helpers.php';
require_once __DIR__ . '/../../inc/display-styles.php';

function mrn_contract_memo_test_assert( $condition, $message ) {
	if ( $condition ) {
		return;
	}

	fwrite( STDERR, "FAIL: {$message}\n" );
	exit( 1 );
}

function mrn_contract_memo_test_fields( $suffix ) {
	return array(
		array(
			'key'   => 'field_memo_label_' . $suffix,
			'name'  => 'label',
			'label' => 'Label',
			'type'  => 'text',
		),
		array(
			'key'   => 'field_memo_heading_' . $suffix,
			'name'  => 'heading',
			'label' => 'Heading',
			'type'  => 'text',
		),
		array(
			'key'        => 'field_memo_items_' . $suffix,
			'name'       => 'items',
			'label'      => 'Items',
			'type'       => 'repeater',
			'sub_fields' => array(
				array(
					'key'   => 'field_memo_item_text_' . $suffix,
					'name'  => 'text',
					'label' => 'Text',
					'type'  => 'textarea',
				),
			),
		),
		array(
			'key'           => 'field_memo_background_' . $suffix,
			'name'          => 'background_color',
			'label'         => 'Background',
			'type'          => 'select',
			'choices'       => array( 'none' => 'None' ),
			'default_value' => 'none',
		),
	);
}

$layouts = array(
	'basic'      => mrn_contract_memo_test_fields( 'a' ),
	'card_rows'  => mrn_contract_memo_test_fields( 'b' ),
	'two_column' => mrn_contract_memo_test_fields( 'c' ),
);

foreach ( $layouts as $layout_name => $fields ) {
	$fresh  = mrn_base_stack_apply_primary_layout_field_contract_uncached( $fields, true, $layout_name );
	$first  = mrn_base_stack_apply_primary_layout_field_contract( $fields, true, $layout_name );
	$reused = mrn_base_stack_apply_primary_layout_field_contract( $fields, true, $layout_name );

	mrn_contract_memo_test_assert( count( $fresh ) > count( $fields ), "The contract injects fields for {$layout_name}." );
	mrn_contract_memo_test_assert( $fresh === $first, "The first memoized build of {$layout_name} equals a fresh build." );
	mrn_contract_memo_test_assert( $fresh === $reused, "A reused build of {$layout_name} equals a fresh build." );
}

$basic_as_card = mrn_base_stack_apply_primary_layout_field_contract( $layouts['basic'], true, 'card_rows' );
mrn_contract_memo_test_assert(
	$basic_as_card === mrn_base_stack_apply_primary_layout_field_contract_uncached( $layouts['basic'], true, 'card_rows' ),
	'The same fields under another layout name are built for that layout.'
);

$nested = mrn_base_stack_apply_primary_layout_field_contract( $layouts['basic'], false, '' );
mrn_contract_memo_test_assert(
	$nested === mrn_base_stack_apply_primary_layout_field_contract_uncached( $layouts['basic'], false, '' ),
	'Nested field lists are built without the memo.'
);

$unserializable                       = $layouts['basic'];
$unserializable[1]['render_callback'] = static function () {
	return '';
};
$built = mrn_base_stack_apply_primary_layout_field_contract( $unserializable, true, 'basic' );
mrn_contract_memo_test_assert( count( $built ) > count( $unserializable ), 'Fields that cannot be serialized are still built.' );

echo "Layout contract memo tests passed.\n";
