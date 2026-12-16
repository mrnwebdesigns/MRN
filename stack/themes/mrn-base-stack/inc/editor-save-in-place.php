<?php
/**
 * Save the Classic Editor in place.
 *
 * Opt-in (MRN_EDITOR_SAVE_IN_PLACE or the mrn_base_stack_save_in_place_enabled
 * filter). Updating a published post sends WordPress's own edit form in the
 * background instead of navigating away. post.php runs its normal editpost
 * path, with every plugin's save hooks; only the final redirect is answered
 * with JSON, so the editor stays open and does not rebuild.
 *
 * Publishing, scheduling, status, visibility or date changes, previews and
 * other submit buttons keep WordPress's native submission.
 *
 * ACF validation runs inside the save request instead of a separate one, and
 * its errors are shown through ACF's own validator.
 *
 * @package mrn-base-stack
 */

/**
 * Whether the editor may save in place on this request.
 *
 * @return bool
 */
function mrn_base_stack_save_in_place_enabled() {
	$enabled = defined( 'MRN_EDITOR_SAVE_IN_PLACE' ) && true === MRN_EDITOR_SAVE_IN_PLACE;
	return (bool) apply_filters( 'mrn_base_stack_save_in_place_enabled', $enabled );
}

/**
 * Load the adapter on a published post's Classic Editor form.
 *
 * @param string $hook_suffix Current admin page.
 * @return void
 */
function mrn_base_stack_enqueue_save_in_place( $hook_suffix ) {
	if ( 'post.php' !== $hook_suffix || ! mrn_base_stack_save_in_place_enabled() || ! function_exists( 'mrn_base_stack_admin_is_safe_acf_editor_helper_screen' ) ) {
		return;
	}
	$post_id = isset( $_GET['post'] ) ? absint( wp_unslash( $_GET['post'] ) ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only context lookup; capability checked below.
	$post    = $post_id ? get_post( $post_id ) : null;
	if ( ! $post instanceof WP_Post || 'publish' !== $post->post_status || ! mrn_base_stack_admin_is_safe_acf_editor_helper_screen( get_current_screen() ) || ! current_user_can( 'edit_post', $post_id ) ) {
		return;
	}

	$path = '/js/admin-save-in-place.js';
	wp_enqueue_script( 'mrn-base-stack-save-in-place', get_template_directory_uri() . $path, array( 'jquery', 'post', 'wp-a11y' ), (string) filemtime( get_template_directory() . $path ), true );
	$data = array(
		'saving'  => __( 'Saving…', 'mrn-base-stack' ),
		'view'    => __( 'View', 'mrn-base-stack' ),
		'dismiss' => __( 'Dismiss this notice.', 'mrn-base-stack' ),
		'retry'   => __( 'Save with a page reload', 'mrn-base-stack' ),
		'failed'  => __( 'The page could not be saved. Your changes are still in the editor.', 'mrn-base-stack' ),
		'unknown' => __( 'The save did not confirm, so it may or may not have finished. Reload the page to see what was saved before you edit further.', 'mrn-base-stack' ),
		'leave'   => __( 'The changes you made will be lost if you navigate away from this page.', 'mrn-base-stack' ),
	);
	wp_add_inline_script( 'mrn-base-stack-save-in-place', 'window.mrnSaveInPlace = ' . wp_json_encode( $data ) . ';', 'before' );
	wp_add_inline_style( 'common', '.mrn-save-in-place-toast{position:fixed;z-index:100000;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(560px,calc(100vw - 32px));margin:0;padding:10px 16px;border-radius:4px;background:#1d2327;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.2)}.mrn-save-in-place-toast[hidden]{display:none}.mrn-save-in-place-toast.-error{background:#b32d2e}.mrn-save-in-place-toast button{margin-left:12px}' );
}
add_action( 'admin_enqueue_scripts', 'mrn_base_stack_enqueue_save_in_place', 32 );

/**
 * Validate ACF values inside an in-place save instead of a separate request.
 *
 * For an in-place save the editor skips ACF's own validation request and marks
 * the save instead. ACF's validation then runs here, before post.php writes
 * anything, exactly as its validation request would. Errors are answered in
 * that request's shape and nothing is saved.
 *
 * @return void
 */
function mrn_base_stack_save_in_place_validate() {
	// phpcs:disable WordPress.Security.NonceVerification.Missing -- Verified below before use.
	if ( empty( $_POST['mrn_save_in_place'] ) || empty( $_POST['mrn_save_in_place_validate'] ) || ! isset( $_POST['action'] ) || 'editpost' !== $_POST['action'] ) {
		return;
	}
	$post_id = isset( $_POST['post_ID'] ) && is_scalar( $_POST['post_ID'] ) ? absint( wp_unslash( $_POST['post_ID'] ) ) : 0;
	$nonce   = isset( $_POST['_wpnonce'] ) && is_string( $_POST['_wpnonce'] ) ? sanitize_text_field( wp_unslash( $_POST['_wpnonce'] ) ) : '';
	// phpcs:enable WordPress.Security.NonceVerification.Missing
	if ( ! $post_id || ! mrn_base_stack_save_in_place_enabled() || ! function_exists( 'acf_validate_save_post' ) || ! function_exists( 'acf_get_validation_errors' )
		|| ! wp_verify_nonce( $nonce, 'update-post_' . $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
		return;
	}
	if ( acf_validate_save_post() ) {
		return;
	}
	wp_send_json_error(
		array(
			'code'   => 'invalid',
			'errors' => acf_get_validation_errors(),
		)
	);
}
// After the stale-form check (priority 1), before post.php writes anything.
add_action( 'load-post.php', 'mrn_base_stack_save_in_place_validate', 5 );

/**
 * Answer an in-place save with JSON where WordPress would redirect.
 *
 * Runs at the end of post.php's editpost path, after edit_post() and every
 * save hook. Requests without the in-place flag keep their redirect.
 *
 * @param string $location Redirect target.
 * @param int    $post_id  Saved post.
 * @return string
 */
function mrn_base_stack_save_in_place_response( $location, $post_id ) {
	// phpcs:disable WordPress.Security.NonceVerification.Missing -- Verified below before use.
	if ( empty( $_POST['mrn_save_in_place'] ) || ! empty( $_POST['mrn_usb_update_and_view'] ) || ! mrn_base_stack_save_in_place_enabled() ) {
		return $location;
	}
	$nonce = isset( $_POST['_wpnonce'] ) && is_string( $_POST['_wpnonce'] ) ? sanitize_text_field( wp_unslash( $_POST['_wpnonce'] ) ) : '';
	// phpcs:enable WordPress.Security.NonceVerification.Missing
	$post = get_post( $post_id );
	if ( ! $post instanceof WP_Post || ! wp_verify_nonce( $nonce, 'update-post_' . $post->ID ) || ! current_user_can( 'edit_post', $post->ID ) ) {
		return $location;
	}

	$type = get_post_type_object( $post->post_type );
	$data = array(
		'message'   => $type && ! empty( $type->labels->item_updated ) ? $type->labels->item_updated : __( 'Saved.', 'mrn-base-stack' ),
		'status'    => $post->post_status,
		'location'  => $location,
		'viewUrl'   => is_post_type_viewable( $post->post_type ) ? get_permalink( $post ) : '',
		'revisions' => wp_revisions_enabled( $post ) ? count( wp_get_post_revisions( $post->ID, array( 'fields' => 'ids' ) ) ) : null,
	);
	wp_send_json_success( apply_filters( 'mrn_base_stack_save_in_place_data', $data, $post ) );
	return $location;
}
add_filter( 'redirect_post_location', 'mrn_base_stack_save_in_place_response', PHP_INT_MAX, 2 );
