<?php
/**
 * Extend Site Configurations without modifying the Config Helper plugin.
 *
 * @package MRNVisualEditor
 */

namespace MRN\VisualEditor;

defined( 'ABSPATH' ) || exit;

/** New-page choices. Existing visual drafts remain editable in every mode. */
function choices() {
	return array(
		'classic' => __( 'Classic — use the existing builder for new pages.', 'mrn-visual-editor' ),
		'hybrid'  => __( 'Hybrid — keep the existing builder and offer Add Visual Page.', 'mrn-visual-editor' ),
		'visual'  => __( 'Visual — open new pages in the visual editor by default.', 'mrn-visual-editor' ),
	);
}

add_action(
	'mrn_config_helper_render_admin_content_type_settings',
	static function () {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		?>
		<div class="mrn-config-helper-card">
		<h2><?php esc_html_e( 'Page editor', 'mrn-visual-editor' ); ?></h2>
		<fieldset>
			<legend><strong><?php esc_html_e( 'Editor for new pages', 'mrn-visual-editor' ); ?></strong></legend>
			<?php foreach ( choices() as $value => $description ) : ?>
				<p><label>
					<input type="radio" name="mrn_visual_editor_mode" value="<?php echo esc_attr( $value ); ?>" <?php checked( get_option( MODE_OPTION, 'classic' ), $value ); ?> />
					<?php echo esc_html( $description ); ?>
				</label></p>
			<?php endforeach; ?>
			<p class="description"><?php esc_html_e( 'Existing pages keep their editor and content. Changing this setting never converts a page.', 'mrn-visual-editor' ); ?></p>
		</fieldset>
		</div>
		<?php
	}
);

add_action(
	'mrn_config_helper_handle_save',
	static function ( $tab ) {
		if ( 'admin' !== $tab || ! current_user_can( 'manage_options' ) || ! isset( $_POST['mrn_visual_editor_mode'] ) ) {
			return;
		}
		check_admin_referer( 'mrn_config_helper_save_settings' );
		$value = sanitize_key( wp_unslash( $_POST['mrn_visual_editor_mode'] ) );
		if ( isset( choices()[ $value ] ) ) {
			update_option( MODE_OPTION, $value, false );
		}
	}
);
