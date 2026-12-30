<?php
/**
 * Plugin Name: MRN Visual Lab — Offline forms
 * Description: Show the local form's status while the newsletter provider is disconnected.
 *
 * @package MRNVisualLab
 */

defined( 'ABSPATH' ) || exit;

// Install only as a local fixture, never as part of the Visual Editor plugin.
add_action(
	'init',
	static function () {
		if ( 'local' !== wp_get_environment_type() || 'visual' !== basename( dirname( ABSPATH ) )
			|| ! function_exists( 'mrn_local_safety_is_local_clone' ) || ! mrn_local_safety_is_local_clone()
			|| shortcode_exists( 'mc4wp_form' ) ) {
			return;
		}
		add_shortcode(
			'mc4wp_form',
			static function ( $attributes ) {
				$id = absint( $attributes['id'] ?? 0 );
				if ( ! $id || 'mc4wp-form' !== get_post_type( $id ) || 'publish' !== get_post_status( $id ) ) {
					return '';
				}
				return sprintf(
					'<span style="color:#fff;background:#111827;padding:0.25em 0.5em;display:inline-block">%s</span>',
					esc_html(
						sprintf(
							/* translators: %s is the name of the disconnected form. */
							__( '%s is disabled on this test site.', 'mrn-visual-editor' ),
							get_the_title( $id )
						)
					)
				);
			}
		);
	},
	100
);
