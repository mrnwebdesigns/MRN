<?php
/**
 * Read-only site context for the Visual Editor canvas.
 *
 * @package MRNVisualEditor
 */

namespace MRN\VisualEditor;

defined( 'ABSPATH' ) || exit;

add_action(
	'enqueue_block_editor_assets',
	static function () {
		global $post;
		if ( ! is_visual( $post ) || ! current_user_can( 'edit_post', $post->ID ) ) {
			return;
		}
		$root = dirname( __DIR__ );
		$url  = plugins_url( 'blocks/chrome.js', $root . '/mrn-visual-editor.php' );
		wp_enqueue_script(
			'mrn-visual-chrome',
			$url,
			array( 'wp-plugins', 'wp-components', 'wp-element', 'wp-i18n' ),
			(string) filemtime( $root . '/blocks/chrome.js' ),
			true
		);
		wp_set_script_translations( 'mrn-visual-chrome', 'mrn-visual-editor' );

		// New auto-drafts do not have a readable preview yet. Only send a local path.
		$preview = 'auto-draft' === $post->post_status ? home_url( '/' ) : get_preview_post_link( $post );
		if ( $preview && wp_is_internal_link( $preview ) ) {
			$path = wp_make_link_relative( add_query_arg( 'no_admin_bar', '1', $preview ) );
			wp_add_inline_script( 'mrn-visual-chrome', 'window.mrnVisualChromePath = ' . wp_json_encode( $path, JSON_HEX_TAG ) . ';', 'before' );
		}
	}
);

add_action(
	'enqueue_block_assets',
	static function () {
		global $post;
		if ( ! is_admin() || ! is_visual( $post ) || ! get_current_screen() || ! get_current_screen()->is_block_editor()
			|| wp_should_load_block_editor_scripts_and_styles() ) {
			return;
		}
		$menu = get_stylesheet_directory() . '/css/mega-menu.css';
		if ( is_child_theme() && is_readable( $menu ) ) {
			wp_enqueue_style( 'mrn-visual-menu', get_stylesheet_directory_uri() . '/css/mega-menu.css', array(), (string) filemtime( $menu ) );
		}
		$root = dirname( __DIR__ );
		$url  = plugins_url( 'blocks/chrome.css', $root . '/mrn-visual-editor.php' );
		wp_enqueue_style( 'mrn-visual-chrome', $url, array(), (string) filemtime( $root . '/blocks/chrome.css' ) );
	},
	20
);
