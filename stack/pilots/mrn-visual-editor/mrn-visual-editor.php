<?php
/**
 * Plugin Name: MRN Visual Editor
 * Description: Opt-in ACF block editing for new MRN Stack pages. Existing builder pages retain their editor.
 * Version: 0.1.0
 * Requires at least: 6.7
 * Requires PHP: 8.1
 * Requires Plugins: advanced-custom-fields-pro, mrn-reusable-block-library
 * Text Domain: mrn-visual-editor
 *
 * @package MRNVisualEditor
 */

namespace MRN\VisualEditor;

defined( 'ABSPATH' ) || exit;

const MODE_OPTION = 'mrn_visual_editor_mode';
const META_KEY    = '_mrn_visual_editor';

/** Changing the site default never reinterprets an existing page. */
function is_visual( $post ) {
	$post = $post ? get_post( $post ) : null;
	return $post && 'page' === $post->post_type && '1' === get_post_meta( $post->ID, META_KEY, true );
}

/** Load after the parent theme and before ACF initializes its blocks. */
function boot() {
	if ( 'mrn-base-stack' !== get_template() || ! function_exists( 'mrn_base_stack_render_builder_row' )
		|| ! function_exists( 'mrn_rbl_render_fields_as_block' ) || ! function_exists( 'acf_register_block_type' )
		|| ! defined( 'ACF_VERSION' ) || version_compare( ACF_VERSION, '6.7', '<' ) ) {
		add_action(
			'admin_notices',
			static function () {
				if ( current_user_can( 'manage_options' ) ) {
					wp_admin_notice( esc_html__( 'MRN Visual Editor needs the MRN base theme, Reusable Block Library and ACF PRO 6.7 or newer.', 'mrn-visual-editor' ), array( 'type' => 'error' ) );
				}
			}
		);
		return;
	}

	require_once __DIR__ . '/includes/blocks.php';
	require_once __DIR__ . '/includes/editor.php';
	if ( is_admin() ) {
		require_once __DIR__ . '/includes/settings.php';
	}
}
add_action( 'after_setup_theme', __NAMESPACE__ . '\\boot', 90 );
