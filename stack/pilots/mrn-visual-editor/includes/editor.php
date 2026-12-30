<?php
/**
 * Per-page routing. The marker is written only during new-page creation.
 *
 * @package MRNVisualEditor
 */

namespace MRN\VisualEditor;

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/chrome.php';

add_action(
	'admin_menu',
	static function () {
		if ( 'hybrid' === get_option( MODE_OPTION, 'classic' ) ) {
			$title = __( 'Add Visual Page', 'mrn-visual-editor' );
			add_submenu_page( 'edit.php?post_type=page', $title, $title, 'edit_pages', 'post-new.php?post_type=page&mrn_visual=1' );
		}
	},
	90
);

/** Use core's nonce-free new-page screen. No existing post ID comes from the request. */
function prepare_new_page() {
	$mode = get_option( MODE_OPTION, 'classic' );
	// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Selects an editor for the new auto-draft, never an existing page.
	$requested = isset( $_GET['mrn_visual'] ) && '1' === $_GET['mrn_visual'];
	if ( 'visual' !== $mode && ! ( 'hybrid' === $mode && $requested ) ) {
		return;
	}
	$screen = get_current_screen();
	if ( ! $screen || 'page' !== $screen->post_type || ! current_user_can( 'edit_pages' ) ) {
		return;
	}
	add_post_type_support( 'page', 'editor' );
	add_action(
		'wp_after_insert_post',
		static function ( $id, $post, $update ) {
			if ( ! $update && 'page' === $post->post_type && 'auto-draft' === $post->post_status
				&& (int) $post->post_author === get_current_user_id() && current_user_can( 'edit_post', $id ) ) {
				add_post_meta( $id, META_KEY, '1', true );
			}
		},
		10,
		3
	);
}
add_action( 'load-post-new.php', __NAMESPACE__ . '\\prepare_new_page' );

add_filter(
	'use_block_editor_for_post',
	static function ( $enabled, $post ) {
		if ( ! is_visual( $post ) ) {
			return $enabled;
		}
		if ( is_admin() ) {
			add_post_type_support( 'page', 'editor' );
		}
		return true;
	},
	110,
	2
);

// Restore the content schema before core builds REST routes for this page.
// Do not expose previously hidden legacy body fields on collection requests.
add_action(
	'rest_api_init',
	static function () {
		global $wp;
		$route = $wp->query_vars['rest_route'] ?? '';
		if ( preg_match( '~^/wp/v2/pages/([1-9][0-9]*)(?:/|$)~', $route, $matches ) && is_visual( (int) $matches[1] ) ) {
			add_post_type_support( 'page', 'editor' );
		}
	},
	1
);

add_filter(
	'acf/location/match_rule',
	static function ( $match, $rule, $screen, $group ) {
		$builders = array(
			'group_mrn_hero_builder',
			'group_mrn_content_builder',
			'group_mrn_after_content_builder',
			'group_mrn_page_template_sidebar',
			'group_flexible_content_home',
		);
		if ( in_array( $group['key'] ?? '', $builders, true ) && is_visual( $screen['post_id'] ?? 0 ) ) {
			return false;
		}
		return $match;
	},
	20,
	4
);

add_filter(
	'allowed_block_types_all',
	static function ( $allowed, $context ) {
		if ( ! is_visual( $context->post ?? null ) || false === $allowed ) {
			return $allowed;
		}
		$names = mrn_visual_insertable_blocks( $context->post->ID );
		return is_array( $allowed ) ? array_values( array_intersect( $names, $allowed ) ) : $names;
	},
	20,
	2
);

add_filter(
	'block_editor_settings_all',
	static function ( $settings, $context ) {
		if ( ! is_visual( $context->post ?? null ) ) {
			return $settings;
		}
		$settings['canLockBlocks']     = current_user_can( 'manage_options' );
		$settings['codeEditingEnabled'] = current_user_can( 'manage_options' );
		$settings['disableCustomColors'] = true;
		$settings['disableCustomFontSizes'] = true;
		$settings['disableCustomGradients'] = true;
		return $settings;
	},
	20,
	2
);

add_filter(
	'display_post_states',
	static function ( $states, $post ) {
		if ( is_visual( $post ) ) {
			$states['mrn_visual'] = __( 'Visual', 'mrn-visual-editor' );
		}
		return $states;
	},
	10,
	2
);

/** Use the Stack's editor font resolver. Never request a remote font in wp-admin. */
function enqueue_canvas_fonts() {
	if ( ! is_callable( array( 'MRN_Google_Fonts', 'append_editor_css' ) )
		|| ! is_callable( array( 'MRN_Google_Fonts', 'inject_tinymce_content_style' ) ) ) {
		return;
	}
	$settings = \MRN_Google_Fonts::get_settings();
	if ( empty( $settings['enabled'] ) || empty( $settings['load_on_frontend'] ) ) {
		return;
	}
	$uploads = wp_get_upload_dir();
	$prefix  = trailingslashit( $uploads['baseurl'] ) . 'mrn-google-fonts/';
	foreach ( explode( ',', \MRN_Google_Fonts::append_editor_css( '' ) ) as $url ) {
		if ( str_starts_with( $url, $prefix ) && wp_is_internal_link( $url ) ) {
			wp_enqueue_style( 'mrn-visual-fonts', $url, array(), \MRN_Google_Fonts::VERSION );
			$editor = \MRN_Google_Fonts::inject_tinymce_content_style( array() );
			wp_add_inline_style( 'mrn-visual-fonts', $editor['content_style'] ?? '' );
			break;
		}
	}
}

// The Stack discovers hero assets from flexible rows. Block pages store them in post_content.
add_filter(
	'mrn_base_stack_layout_style_keys_for_post',
	static function ( $keys, $post_id ) {
		if ( is_visual( $post_id ) && ( is_admin() || has_block( 'acf/mrn-hero', $post_id ) ) ) {
			$keys['hero'] = true;
		}
		return $keys;
	},
	10,
	2
);

/** Canvas only. Core disables the admin asset pass while filling its iframe. */
function enqueue_canvas_styles() {
	global $post;
	if ( ! is_admin() || ! is_visual( $post ) || ! get_current_screen() || ! get_current_screen()->is_block_editor()
		|| wp_should_load_block_editor_scripts_and_styles() ) {
		return;
	}
	wp_enqueue_style( 'mrn-base-stack-style', get_template_directory_uri() . '/style.css', array(), wp_get_theme( get_template() )->get( 'Version' ) );
	if ( function_exists( 'mrn_base_stack_enqueue_layout_styles_for_post' ) ) {
		mrn_base_stack_enqueue_layout_styles_for_post( $post->ID );
	}
	if ( is_child_theme() ) {
		wp_enqueue_style( 'mrn-visual-child', get_stylesheet_uri(), array( 'mrn-base-stack-style' ), wp_get_theme()->get( 'Version' ) );
		$custom = get_stylesheet_directory() . '/css/custom.css';
		if ( is_file( $custom ) ) {
			wp_enqueue_style( 'mrn-visual-custom', get_stylesheet_directory_uri() . '/css/custom.css', array( 'mrn-visual-child' ), (string) filemtime( $custom ) );
		}
	}
	enqueue_canvas_fonts();
	if ( function_exists( 'mrnwebdesigns_enqueue_display_looks' ) ) {
		mrnwebdesigns_enqueue_display_looks();
	}
	$file = dirname( __DIR__ ) . '/blocks/editor.css';
	wp_enqueue_style( 'mrn-visual-controls', plugins_url( 'blocks/editor.css', dirname( __DIR__ ) . '/mrn-visual-editor.php' ), array( 'mrn-base-stack-style' ), (string) filemtime( $file ) );

	// Site Styles normally prints into the parent document, outside the canvas.
	if ( function_exists( 'mrn_site_colors_print_css_variables' ) ) {
		ob_start();
		mrn_site_colors_print_css_variables();
		$styles = (string) ob_get_clean();
		// Keep the CSS inside the trusted Stack style elements. wp_strip_all_tags removes it.
		wp_add_inline_style( 'mrn-visual-controls', (string) preg_replace( '~</?style\b[^>]*>~i', '', $styles ) );
	}
	// This child's mobile rule targets main, which is outside the editable rows.
	if ( 'mrnwebdesigns-child' === get_stylesheet() ) {
		wp_add_inline_style( 'mrn-visual-controls', '@media (max-width:767px){.mrn-visual-content .mrn-hero{padding-bottom:32px!important}}' );
	}
	$logos = dirname( __DIR__ ) . '/blocks/logos.css';
	wp_enqueue_style( 'mrn-visual-logos', plugins_url( 'blocks/logos.css', dirname( __DIR__ ) . '/mrn-visual-editor.php' ), array( 'mrn-visual-controls' ), (string) filemtime( $logos ) );
	$label = wp_json_encode( __( 'Page title', 'mrn-visual-editor' ), JSON_HEX_TAG );
	wp_add_inline_style( 'mrn-visual-controls', ':root{--mrn-visual-page-label:' . $label . ';}' );
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\enqueue_canvas_styles' );

// Keep the layout picker outside the iframe and off Classic pages.
add_action(
	'enqueue_block_editor_assets',
	static function () {
		global $post;
		if ( ! is_visual( $post ) ) {
			return;
		}
		$root = dirname( __DIR__ );
		$url  = plugins_url( 'blocks/', $root . '/mrn-visual-editor.php' );
		wp_enqueue_style( 'mrn-visual-library', $url . 'library.css', array( 'wp-edit-post' ), (string) filemtime( $root . '/blocks/library.css' ) );
		wp_enqueue_script(
			'mrn-visual-library',
			$url . 'library.js',
			array( 'wp-plugins', 'wp-editor', 'wp-blocks', 'wp-block-editor', 'wp-components', 'wp-data', 'wp-element', 'wp-i18n' ),
			(string) filemtime( $root . '/blocks/library.js' ),
			true
		);
		wp_enqueue_script(
			'mrn-visual-authoring',
			$url . 'authoring.js',
			array( 'mrn-visual-library', 'wp-dom-ready', 'wp-data', 'wp-block-editor' ),
			(string) filemtime( $root . '/blocks/authoring.js' ),
			true
		);
		// Native inserter and MRN sections use the same set of complex layouts.
		$expanded = array_merge( array( 'acf/mrn-cards' ), array_keys( mrn_visual_catalog_layouts() ) );
		wp_add_inline_script( 'mrn-visual-authoring', 'window.mrnVisualExpandedBlocks = ' . wp_json_encode( $expanded ) . ';', 'before' );
		wp_enqueue_script(
			'mrn-visual-quick',
			$url . 'quick.js',
			array( 'wp-block-editor', 'wp-data', 'wp-dom-ready', 'wp-i18n', 'wp-notices', 'jquery' ),
			(string) filemtime( $root . '/blocks/quick.js' ),
			true
		);
		wp_enqueue_script(
			'mrn-visual-logos',
			$url . 'logos.js',
			array( 'mrn-visual-quick' ),
			(string) filemtime( $root . '/blocks/logos.js' ),
			true
		);
		wp_set_script_translations( 'mrn-visual-logos', 'mrn-visual-editor' );
		wp_set_script_translations( 'mrn-visual-quick', 'mrn-visual-editor' );
		wp_set_script_translations( 'mrn-visual-library', 'mrn-visual-editor' );
	}
);

add_filter(
	'template_include',
	static function ( $template ) {
		return is_page() && is_visual( get_queried_object_id() ) && ! is_embed() ? dirname( __DIR__ ) . '/templates/page.php' : $template;
	},
	80
);
