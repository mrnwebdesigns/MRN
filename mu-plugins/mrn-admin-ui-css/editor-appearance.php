<?php
/** Shared appearance for native Classic and ACF editing surfaces. */
defined( 'ABSPATH' ) || exit;

function mrn_admin_editor_appearance_screen() {
	if ( ! mrn_admin_appearance_enabled() ) { return false; }
	return ( function_exists( 'mrn_editor_experience_screen' ) && mrn_editor_experience_screen() )
		|| 'settings' === mrn_admin_ui_modern_screen();
}

add_filter( 'admin_body_class', function ( $classes ) {
	return $classes . ( mrn_admin_editor_appearance_screen() ? ' mrn-editor-appearance' : '' );
} );

add_action( 'admin_enqueue_scripts', function () {
	if ( ! mrn_admin_editor_appearance_screen() ) { return; }
	wp_enqueue_style( 'mrn-editor-appearance', content_url( 'mu-plugins/mrn-admin-ui-css/editor-appearance.css' ), array( 'mrn-admin-shell' ), (string) filemtime( __DIR__ . '/editor-appearance.css' ) );
	wp_register_script( 'mrn-editor-appearance', content_url( 'mu-plugins/mrn-admin-ui-css/editor-appearance.js' ), array(), (string) filemtime( __DIR__ . '/editor-appearance.js' ), true );
	wp_localize_script( 'mrn-editor-appearance', 'mrnEditorAppearance', array(
		'contentCss' => add_query_arg( 'ver', (string) filemtime( __DIR__ . '/editor-content.css' ), content_url( 'mu-plugins/mrn-admin-ui-css/editor-content.css' ) ),
	) );
}, 35 );

/** Core has loaded TinyMCE, but has not initialized editors yet. Covers the JS API too. */
function mrn_admin_editor_appearance_scripts() {
	if ( mrn_admin_editor_appearance_screen() ) { wp_print_scripts( 'mrn-editor-appearance' ); }
}
add_action( 'wp_tiny_mce_init', 'mrn_admin_editor_appearance_scripts' );
add_action( 'print_default_editor_scripts', 'mrn_admin_editor_appearance_scripts' );
