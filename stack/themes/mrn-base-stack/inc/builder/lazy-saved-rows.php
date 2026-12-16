<?php
/**
 * Render saved builder rows only when an editor opens them.
 *
 * Opt-in (MRN_EDITOR_LAZY_SECTIONS or the mrn_base_stack_lazy_saved_rows_enabled
 * filter). Saved rows after the first in each top-level Stack builder render
 * ACF's native row wrapper, hidden inputs and handle, without their fields.
 * Opening a row loads its fields through ACF's own layout renderer.
 *
 * Saving stays ACF's native save. A row that was never opened posts no field
 * values, and ACF leaves the values it does not receive as stored. ACF stores
 * rows by position, so a row that was moved, or saved to a preview, before it
 * was opened is refilled from its stored values before ACF saves.
 *
 * Each builder with unopened rows posts a token of its stored row layouts. A
 * save whose token no longer matches the stored rows is refused before anything
 * is written, so one row's values are never written over another's. After a
 * save in place the editor keeps its rows; unopened rows then post the stored
 * position they now hold (mrn_lazy_saved_rows_index), since their row ids
 * still carry the position they were rendered at.
 *
 * @package mrn-base-stack
 */

/**
 * Whether saved rows may be deferred on this request.
 *
 * @return bool
 */
function mrn_base_stack_lazy_saved_rows_enabled() {
	$enabled = defined( 'MRN_EDITOR_LAZY_SECTIONS' ) && true === MRN_EDITOR_LAZY_SECTIONS;
	return (bool) apply_filters( 'mrn_base_stack_lazy_saved_rows_enabled', $enabled );
}

/**
 * Number of leading saved rows per builder that render immediately.
 *
 * @return int
 */
function mrn_base_stack_lazy_saved_rows_eager_count() {
	return max( 0, (int) apply_filters( 'mrn_base_stack_lazy_saved_rows_eager_count', 1 ) );
}

/**
 * Per-request render state.
 *
 * @return array<string, mixed>
 */
function &mrn_base_stack_lazy_saved_rows_state() {
	if ( ! isset( $GLOBALS['mrn_lazy_saved_rows'] ) || ! is_array( $GLOBALS['mrn_lazy_saved_rows'] ) ) {
		$GLOBALS['mrn_lazy_saved_rows'] = array(
			'active' => false,
			'fields' => array(),
		);
	}
	return $GLOBALS['mrn_lazy_saved_rows'];
}

/**
 * Whether a field is a top-level Stack builder field rendered in the post form.
 *
 * @param array<string, mixed> $field ACF field.
 * @return bool
 */
function mrn_base_stack_is_lazy_saved_row_field( array $field ) {
	return function_exists( 'mrn_base_stack_is_lazy_builder_field' ) && mrn_base_stack_is_lazy_builder_field( $field );
}

/**
 * Token of a builder's stored row layouts, in order.
 *
 * @param mixed $stored Stored layouts from acf_get_metadata_by_field().
 * @return string
 */
function mrn_base_stack_lazy_saved_rows_token( $stored ) {
	$layouts = is_array( $stored ) ? array_values( array_map( 'strval', $stored ) ) : array();
	return md5( (string) wp_json_encode( $layouts ) );
}

/**
 * Stored row layouts and token for a top-level builder field on a post.
 *
 * @param string $field_key Field key.
 * @param int    $post_id   Post ID.
 * @return array{layouts: array<int, string>, token: string}|null
 */
function mrn_base_stack_lazy_saved_rows_stored( $field_key, $post_id ) {
	if ( ! function_exists( 'acf_get_field' ) || ! function_exists( 'acf_get_metadata_by_field' ) ) {
		return null;
	}
	$field = acf_get_field( $field_key );
	if ( ! is_array( $field ) || ! mrn_base_stack_is_lazy_saved_row_field( $field ) ) {
		return null;
	}
	$stored = acf_get_metadata_by_field( $post_id, $field );
	return array(
		'layouts' => is_array( $stored ) ? array_values( array_map( 'strval', $stored ) ) : array(),
		'token'   => mrn_base_stack_lazy_saved_rows_token( $stored ),
	);
}

/**
 * Enable deferral and load the adapter on an existing post's Classic Editor form.
 *
 * @param string $hook_suffix Current admin page.
 * @return void
 */
function mrn_base_stack_enqueue_lazy_saved_rows( $hook_suffix ) {
	if ( 'post.php' !== $hook_suffix || ! mrn_base_stack_lazy_saved_rows_enabled() || ! function_exists( 'acf_get_field_type' )
		|| ! class_exists( '\ACF\Pro\Fields\FlexibleContent\Layout' ) || ! function_exists( 'mrn_base_stack_admin_is_safe_acf_editor_helper_screen' ) ) {
		return;
	}
	$screen  = get_current_screen();
	$post_id = isset( $_GET['post'] ) ? absint( wp_unslash( $_GET['post'] ) ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only context lookup; capability checked below.
	if ( ! $post_id || ! mrn_base_stack_admin_is_safe_acf_editor_helper_screen( $screen ) || ! current_user_can( 'edit_post', $post_id ) ) {
		return;
	}

	// Loaded rows may contain image and editor fields that the initial render did not enqueue.
	if ( function_exists( 'acf_enqueue_uploader' ) ) {
		acf_enqueue_uploader();
	}

	$state           = &mrn_base_stack_lazy_saved_rows_state();
	$state['active'] = true;
	$state['post']   = $post_id;

	$path = '/js/admin-lazy-saved-rows.js';
	wp_enqueue_script( 'mrn-base-stack-lazy-saved-rows', get_template_directory_uri() . $path, array( 'acf-input', 'acf-pro-input' ), (string) filemtime( get_template_directory() . $path ), true );
	wp_add_inline_style( 'acf-input', '.layout.mrn-lazy-row > .mrn-lazy-row-status{margin:0;padding:12px 16px;border-top:1px solid #dcdcde}.layout.mrn-lazy-row.-collapsed > .mrn-lazy-row-status{display:none}.layout.mrn-lazy-row > .mrn-lazy-row-status.-error{color:#b32d2e}' );
}
add_action( 'admin_enqueue_scripts', 'mrn_base_stack_enqueue_lazy_saved_rows', 31 );

/**
 * Collect a row's outline title the way the section outline reads loaded rows.
 *
 * Reads internal_name, heading or label from the row's own fields, including
 * groups and clones, but not from nested repeater or flexible rows.
 *
 * @param array<string, mixed>  $field Direct child field with its value.
 * @param array<string, string> $found Titles found so far, by name.
 * @param int                   $depth Recursion depth.
 * @return void
 */
function mrn_base_stack_lazy_saved_row_titles( array $field, array &$found, $depth = 0 ) {
	$name = (string) ( $field['_name'] ?? '' );
	if ( in_array( $name, array( 'internal_name', 'heading', 'label' ), true ) && ! isset( $found[ $name ] ) && is_string( $field['value'] ?? null ) ) {
		$text = trim( preg_replace( '/\s+/', ' ', wp_strip_all_tags( $field['value'] ) ) );
		if ( '' !== $text ) {
			$found[ $name ] = function_exists( 'mb_substr' ) ? mb_substr( $text, 0, 160 ) : substr( $text, 0, 160 );
		}
	}
	if ( $depth > 3 || ! in_array( $field['type'] ?? '', array( 'group', 'clone' ), true ) || ! is_array( $field['value'] ?? null ) ) {
		return;
	}
	foreach ( (array) ( $field['sub_fields'] ?? array() ) as $sub_field ) {
		if ( is_array( $sub_field ) && isset( $sub_field['key'] ) && array_key_exists( $sub_field['key'], $field['value'] ) ) {
			$sub_field['value'] = $field['value'][ $sub_field['key'] ];
			mrn_base_stack_lazy_saved_row_titles( $sub_field, $found, $depth + 1 );
		}
	}
}

/**
 * Remove the fields of deferred saved rows from the initial render.
 *
 * Only direct children of a top-level builder row reach this filter; nothing
 * nested inside a removed child is prepared or rendered.
 *
 * @param array<string, mixed>|false $field Prepared ACF field.
 * @return array<string, mixed>|false
 */
function mrn_base_stack_prepare_lazy_saved_row( $field ) {
	$state = &mrn_base_stack_lazy_saved_rows_state();
	if ( ! is_array( $field ) || empty( $state['active'] ) || wp_doing_ajax() ) {
		return $field;
	}
	$prefix = (string) ( $field['prefix'] ?? '' );
	if ( 'acf' === $prefix ) {
		if ( mrn_base_stack_is_lazy_saved_row_field( $field ) ) {
			$state['fields'][ (string) $field['key'] ] = array();
		}
		return $field;
	}
	if ( ! preg_match( '/^acf\[(field_[A-Za-z0-9_]+)\]\[row-(\d+)\]$/D', $prefix, $match ) || ! isset( $state['fields'][ $match[1] ] ) ) {
		return $field;
	}
	$index = (int) $match[2];
	if ( $index < mrn_base_stack_lazy_saved_rows_eager_count() ) {
		return $field;
	}
	if ( ! isset( $state['fields'][ $match[1] ][ $index ] ) ) {
		$state['fields'][ $match[1] ][ $index ] = array();
	}
	mrn_base_stack_lazy_saved_row_titles( $field, $state['fields'][ $match[1] ][ $index ] );
	return false;
}
add_filter( 'acf/prepare_field', 'mrn_base_stack_prepare_lazy_saved_row', 30 );

/**
 * Mark the form so the save can refill rows that were moved before opening.
 *
 * @return void
 */
function mrn_base_stack_lazy_saved_rows_form_marker() {
	$state = &mrn_base_stack_lazy_saved_rows_state();
	if ( empty( $state['active'] ) ) {
		return;
	}
	echo '<input type="hidden" name="mrn_lazy_saved_rows" value="1" />';
	wp_nonce_field( 'mrn_base_stack_lazy_saved_rows_' . (int) $state['post'], 'mrn_lazy_saved_rows_nonce', false );
}
add_action( 'edit_form_after_title', 'mrn_base_stack_lazy_saved_rows_form_marker' );

/**
 * Give the adapter the deferred rows after the form has rendered.
 *
 * @return void
 */
function mrn_base_stack_lazy_saved_rows_data() {
	$state = &mrn_base_stack_lazy_saved_rows_state();
	if ( empty( $state['active'] ) || ! wp_script_is( 'mrn-base-stack-lazy-saved-rows', 'enqueued' ) ) {
		return;
	}
	$rows = array();
	foreach ( $state['fields'] as $field_key => $deferred ) {
		foreach ( $deferred as $index => $titles ) {
			$title = $titles['internal_name'] ?? ( $titles['heading'] ?? ( $titles['label'] ?? '' ) );
			$rows[ $field_key ][ (string) $index ] = array( 'title' => $title );
		}
	}
	$tokens = array();
	foreach ( array_keys( $rows ) as $field_key ) {
		$stored = mrn_base_stack_lazy_saved_rows_stored( (string) $field_key, (int) $state['post'] );
		if ( $stored ) {
			$tokens[ $field_key ] = $stored['token'];
		}
	}
	$data = array(
		'postId'  => (int) $state['post'],
		'nonce'   => wp_create_nonce( 'mrn_base_stack_saved_row_' . (int) $state['post'] ),
		'rows'    => (object) $rows,
		'state'   => (object) $tokens,
		'reload'  => __( 'Reload the page to keep editing this section.', 'mrn-base-stack' ),
		'loading' => __( 'Loading section…', 'mrn-base-stack' ),
		'failed'  => __( 'This section could not be loaded. Open it again to retry, or reload the page.', 'mrn-base-stack' ),
		'pending' => __( 'Wait for the section to finish loading before saving.', 'mrn-base-stack' ),
	);
	wp_add_inline_script( 'mrn-base-stack-lazy-saved-rows', 'window.mrnLazySavedRows = ' . wp_json_encode( $data ) . ';', 'before' );
}
add_action( 'admin_footer', 'mrn_base_stack_lazy_saved_rows_data', 5 );

/**
 * Read one stored row in the shape ACF loads and saves.
 *
 * Mirrors ACF's flexible content load_value for a single index, without
 * skipping disabled rows, which still exist in the editor.
 *
 * @param int|string           $post_id Post ID.
 * @param array<string, mixed> $field   Unprepared flexible content field.
 * @param int                  $index   Stored row index.
 * @param array<string, mixed> $layout  Row layout.
 * @return array<string, mixed>
 */
function mrn_base_stack_lazy_saved_row_value( $post_id, array $field, $index, array $layout ) {
	$row = array( 'acf_fc_layout' => $layout['name'] );
	if ( ! function_exists( 'acf_get_value' ) ) {
		return $row;
	}
	foreach ( (array) ( $layout['sub_fields'] ?? array() ) as $sub_field ) {
		$sub_name = (string) ( $sub_field['name'] ?? '' );
		if ( '' === $sub_name ) {
			continue;
		}
		$sub_field['name']        = "{$field['name']}_{$index}_{$sub_name}";
		$row[ $sub_field['key'] ] = acf_get_value( $post_id, $sub_field );
	}
	return $row;
}

/**
 * Whether a top-level field belongs to a field group shown for this post.
 *
 * @param array<string, mixed> $field   ACF field.
 * @param int                  $post_id Post ID.
 * @return bool
 */
function mrn_base_stack_lazy_saved_row_field_on_post( array $field, $post_id ) {
	if ( ! function_exists( 'acf_get_field_group' ) || ! function_exists( 'acf_get_field_groups' ) ) {
		return false;
	}
	$group = acf_get_field_group( $field['parent'] ?? 0 );
	if ( ! is_array( $group ) ) {
		return false;
	}
	foreach ( acf_get_field_groups( array( 'post_id' => $post_id ) ) as $candidate ) {
		if ( ( $candidate['key'] ?? '' ) === $group['key'] ) {
			return true;
		}
	}
	return false;
}

/**
 * Render requested saved rows with ACF's native layout renderer.
 *
 * Several rows share one request so the builder field definition, which the
 * Stack assembles from its layout catalog, is built once rather than per row.
 *
 * @return void
 */
function mrn_base_stack_ajax_saved_rows() {
	$post_id = isset( $_POST['post_id'] ) && is_scalar( $_POST['post_id'] ) ? absint( wp_unslash( $_POST['post_id'] ) ) : 0;
	$nonce   = isset( $_POST['mrn_nonce'] ) && is_string( $_POST['mrn_nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['mrn_nonce'] ) ) : '';
	if ( ! $post_id || ! wp_verify_nonce( $nonce, 'mrn_base_stack_saved_row_' . $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
		wp_send_json_error( array( 'message' => __( 'You cannot load this section.', 'mrn-base-stack' ) ), 403 );
	}
	$type = function_exists( 'acf_get_field_type' ) ? acf_get_field_type( 'flexible_content' ) : false;
	if ( ! mrn_base_stack_lazy_saved_rows_enabled() || ! function_exists( 'acf_get_metadata_by_field' ) || ! function_exists( 'acf_set_form_data' ) || ! function_exists( 'acf_prepare_field' )
		|| ! is_object( $type ) || ! is_callable( array( $type, 'get_layout' ) ) || ! is_callable( array( $type, 'pre_render_fields' ) ) || ! is_callable( array( $type, 'render_layout' ) ) ) {
		wp_send_json_error( array( 'message' => __( 'The section editor is unavailable.', 'mrn-base-stack' ) ), 400 );
		return;
	}
	$requested = isset( $_POST['rows'] ) && is_string( $_POST['rows'] ) ? json_decode( wp_unslash( $_POST['rows'] ), true ) : null; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Each value is sanitized below.
	if ( ! is_array( $requested ) || ! $requested || count( $requested ) > 50 ) {
		wp_send_json_error( array( 'message' => __( 'Invalid section.', 'mrn-base-stack' ) ), 400 );
	}

	acf_set_form_data( 'post_id', $post_id );
	$fields = array();
	$rows   = array();
	foreach ( $requested as $item ) {
		if ( ! is_array( $item ) ) {
			continue;
		}
		$field_key   = isset( $item['field'] ) && is_string( $item['field'] ) ? sanitize_key( $item['field'] ) : '';
		$index       = isset( $item['index'] ) && is_scalar( $item['index'] ) && ctype_digit( (string) $item['index'] ) ? (int) $item['index'] : -1;
		$layout_name = isset( $item['layout'] ) && is_string( $item['layout'] ) ? sanitize_key( $item['layout'] ) : '';
		if ( '' === $field_key || $index < 0 ) {
			continue;
		}
		$id = $field_key . ':' . $index;

		if ( ! array_key_exists( $field_key, $fields ) ) {
			$field = acf_get_field( $field_key );
			if ( ! is_array( $field ) || ! mrn_base_stack_is_lazy_saved_row_field( $field ) || ! mrn_base_stack_lazy_saved_row_field_on_post( $field, $post_id ) ) {
				$fields[ $field_key ] = false;
			} else {
				$prepared           = $field;
				$prepared['prefix'] = 'acf';
				$prepared           = acf_prepare_field( $prepared );
				$fields[ $field_key ] = is_array( $prepared ) ? array(
					'field'    => $field,
					'prepared' => $prepared,
					'stored'   => acf_get_metadata_by_field( $post_id, $field ),
				) : false;
			}
		}
		$entry = $fields[ $field_key ];
		if ( false === $entry ) {
			$rows[ $id ] = array( 'error' => __( 'Invalid section.', 'mrn-base-stack' ) );
			continue;
		}
		// The row must still be the one the editor was given.
		if ( ! is_array( $entry['stored'] ) || ! isset( $entry['stored'][ $index ] ) || $entry['stored'][ $index ] !== $layout_name ) {
			$rows[ $id ] = array( 'error' => __( 'This page was changed since you opened it. Reload the page to edit this section.', 'mrn-base-stack' ) );
			continue;
		}
		$layout = $type->get_layout( $layout_name, $entry['field'] );
		if ( ! is_array( $layout ) ) {
			$rows[ $id ] = array( 'error' => __( 'Invalid section.', 'mrn-base-stack' ) );
			continue;
		}
		$value = mrn_base_stack_lazy_saved_row_value( $post_id, $entry['field'], $index, $layout );
		$type->pre_render_fields( array( $entry['prepared'] ), $post_id );

		// Keep the row's nested add-layout templates deferred, as in the initial render.
		$GLOBALS['mrn_builder_layout_request'] = true;
		ob_start();
		try {
			$type->render_layout( $entry['prepared'], $layout, $index, $value );
			$rows[ $id ] = array( 'html' => ob_get_contents() );
		} finally {
			ob_end_clean();
			unset( $GLOBALS['mrn_builder_layout_request'] );
		}
	}

	wp_send_json_success( array( 'rows' => (object) $rows ) );
}
add_action( 'wp_ajax_mrn_base_stack_saved_rows', 'mrn_base_stack_ajax_saved_rows' );

/**
 * Whether a submitted row carries only ACF's row inputs (never opened).
 *
 * @param array<string, mixed> $row Submitted row.
 * @return bool
 */
function mrn_base_stack_is_unopened_saved_row( array $row ) {
	return ! array_diff( array_keys( $row ), array( 'acf_fc_layout', 'acf_fc_layout_disabled', 'acf_fc_layout_custom_label' ) );
}

/**
 * Refill unopened rows whose stored position will not hold their values.
 *
 * Runs before ACF saves. An unopened row left in place needs nothing: ACF keeps
 * the values it does not receive. A row now at another position, or a save to
 * a preview revision, gets its stored values submitted explicitly.
 *
 * @param int|string $post_id ACF save target.
 * @return void
 */
function mrn_base_stack_refill_lazy_saved_rows( $post_id ) {
	// phpcs:disable WordPress.Security.NonceVerification.Missing -- Verified below before use.
	if ( empty( $_POST['mrn_lazy_saved_rows'] ) || empty( $_POST['acf'] ) || ! is_array( $_POST['acf'] ) ) {
		return;
	}
	$source = isset( $_POST['post_ID'] ) && is_scalar( $_POST['post_ID'] ) ? absint( wp_unslash( $_POST['post_ID'] ) ) : 0;
	$nonce  = isset( $_POST['mrn_lazy_saved_rows_nonce'] ) && is_string( $_POST['mrn_lazy_saved_rows_nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['mrn_lazy_saved_rows_nonce'] ) ) : '';
	// phpcs:enable WordPress.Security.NonceVerification.Missing
	if ( ! $source || ! wp_verify_nonce( $nonce, 'mrn_base_stack_lazy_saved_rows_' . $source ) || ! current_user_can( 'edit_post', $source ) || ! function_exists( 'acf_get_field_type' ) ) {
		return;
	}
	$preview  = isset( $_POST['wp-preview'] ) && 'dopreview' === $_POST['wp-preview']; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- Nonce verified above.
	$in_place = ! $preview && is_numeric( $post_id ) && (int) $post_id === $source;
	$type     = acf_get_field_type( 'flexible_content' );

	foreach ( array_keys( $_POST['acf'] ) as $field_key ) { // phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput -- Nonce verified above; keys are only looked up as ACF field keys.
		$rows  = $_POST['acf'][ $field_key ]; // phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput -- Nonce verified above; ACF sanitizes on save.
		$field = is_string( $field_key ) && is_array( $rows ) ? acf_get_field( $field_key ) : false;
		if ( ! is_array( $field ) || ! mrn_base_stack_is_lazy_saved_row_field( $field ) ) {
			continue;
		}
		$stored   = acf_get_metadata_by_field( $source, $field );
		$stored   = is_array( $stored ) ? $stored : array();
		$indexes  = isset( $_POST['mrn_lazy_saved_rows_index'][ $field_key ] ) && is_array( $_POST['mrn_lazy_saved_rows_index'][ $field_key ] ) ? wp_unslash( $_POST['mrn_lazy_saved_rows_index'][ $field_key ] ) : array(); // phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Nonce verified above; each value is checked as digits below.
		$position = -1;
		foreach ( $rows as $row_id => $row ) {
			if ( 'acfcloneindex' === (string) $row_id || ! is_array( $row ) || ! isset( $row['acf_fc_layout'] ) ) {
				continue;
			}
			++$position;
			if ( ! preg_match( '/^row-(\d+)$/D', (string) $row_id, $match ) || ! mrn_base_stack_is_unopened_saved_row( $row ) ) {
				continue;
			}
			// A row kept through a save in place posts the stored position it now holds.
			$index = isset( $indexes[ $row_id ] ) && is_scalar( $indexes[ $row_id ] ) && ctype_digit( (string) $indexes[ $row_id ] ) ? (int) $indexes[ $row_id ] : (int) $match[1];
			if ( $in_place && $index === $position ) {
				continue;
			}
			$layout_name = (string) wp_unslash( $row['acf_fc_layout'] );
			$layout      = $type ? $type->get_layout( $layout_name, $field ) : false;
			if ( ! isset( $stored[ $index ] ) || $stored[ $index ] !== $layout_name || ! is_array( $layout ) ) {
				// The stored page changed under this form. Leave this builder as stored
				// rather than write one row's values over another's.
				unset( $_POST['acf'][ $field_key ] );
				continue 2;
			}
			$value = mrn_base_stack_lazy_saved_row_value( $source, $field, $index, $layout );
			unset( $value['acf_fc_layout'] );
			if ( function_exists( 'acf_allow_unfiltered_html' ) && ! acf_allow_unfiltered_html() ) {
				// Encode bare ampersands first: WordPress 7.2 otherwise stores &region= as &reg;ion=.
				$value = map_deep(
					$value,
					static function ( $item ) {
						return wp_kses_post( is_string( $item ) ? wp_kses_normalize_entities( $item ) : $item );
					}
				);
			}
			$_POST['acf'][ $field_key ][ $row_id ] = array_merge( $row, wp_slash( $value ) );
		}
	}
}
add_action( 'acf/save_post', 'mrn_base_stack_refill_lazy_saved_rows', 1 );

/**
 * Refuse a save whose builders no longer match the stored rows.
 *
 * The editor's unopened rows point at stored positions. If the stored rows
 * changed since the form was rendered (or last saved in place), refilling them
 * would write one row's values over another's, so nothing is saved.
 *
 * @return void
 */
function mrn_base_stack_reject_stale_lazy_saved_rows() {
	// phpcs:disable WordPress.Security.NonceVerification.Missing -- Verified below before use.
	if ( ! isset( $_SERVER['REQUEST_METHOD'] ) || 'POST' !== $_SERVER['REQUEST_METHOD'] || empty( $_POST['mrn_lazy_saved_rows'] ) || ! isset( $_POST['action'] ) || 'editpost' !== $_POST['action']
		|| empty( $_POST['mrn_lazy_saved_rows_state'] ) || ! is_array( $_POST['mrn_lazy_saved_rows_state'] ) ) {
		return;
	}
	$source = isset( $_POST['post_ID'] ) && is_scalar( $_POST['post_ID'] ) ? absint( wp_unslash( $_POST['post_ID'] ) ) : 0;
	$nonce  = isset( $_POST['mrn_lazy_saved_rows_nonce'] ) && is_string( $_POST['mrn_lazy_saved_rows_nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['mrn_lazy_saved_rows_nonce'] ) ) : '';
	$tokens = wp_unslash( $_POST['mrn_lazy_saved_rows_state'] ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Keys are looked up as field keys; values are compared to computed tokens.
	$inline = ! empty( $_POST['mrn_save_in_place'] );
	// phpcs:enable WordPress.Security.NonceVerification.Missing
	if ( ! $source || ! wp_verify_nonce( $nonce, 'mrn_base_stack_lazy_saved_rows_' . $source ) || ! current_user_can( 'edit_post', $source ) ) {
		return;
	}
	foreach ( $tokens as $field_key => $token ) {
		$stored = is_string( $field_key ) && is_string( $token ) ? mrn_base_stack_lazy_saved_rows_stored( $field_key, $source ) : null;
		if ( $stored && hash_equals( $stored['token'], $token ) ) {
			continue;
		}
		$message = __( 'This page changed since it was opened, so nothing was saved. Reload the page and make your changes again.', 'mrn-base-stack' );
		if ( $inline ) {
			wp_send_json_error(
				array(
					'code'    => 'stale',
					'message' => $message,
				),
				409
			);
		}
		wp_die(
			esc_html( $message ),
			esc_html__( 'Page changed', 'mrn-base-stack' ),
			array(
				'response'  => 409,
				'back_link' => true,
			)
		);
	}
}
add_action( 'load-post.php', 'mrn_base_stack_reject_stale_lazy_saved_rows', 1 );

/**
 * Report each builder's stored rows after a save in place.
 *
 * @param array<string, mixed> $data Response data.
 * @param WP_Post              $post Saved post.
 * @return array<string, mixed>
 */
function mrn_base_stack_lazy_saved_rows_save_in_place_data( $data, $post ) {
	// Runs only from the in-place answer, after core and the caller verified the editpost nonce.
	$tokens = isset( $_POST['mrn_lazy_saved_rows_state'] ) && is_array( $_POST['mrn_lazy_saved_rows_state'] ) ? array_keys( wp_unslash( $_POST['mrn_lazy_saved_rows_state'] ) ) : array(); // phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Nonce verified by the caller; keys are looked up as field keys only.
	foreach ( $tokens as $field_key ) {
		$stored = is_string( $field_key ) ? mrn_base_stack_lazy_saved_rows_stored( $field_key, $post->ID ) : null;
		if ( $stored ) {
			$data['builders'][ $field_key ] = $stored;
		}
	}
	return $data;
}
add_filter( 'mrn_base_stack_save_in_place_data', 'mrn_base_stack_lazy_saved_rows_save_in_place_data', 10, 2 );
