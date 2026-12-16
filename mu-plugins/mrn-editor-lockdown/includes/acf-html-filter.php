<?php
/**
 * Correct HTML filtering for ACF saves by users without unfiltered_html.
 *
 * Before 6.8.13.1, acf_save_post() filters $_POST while it still carries the
 * slashes WordPress adds to request data. The HTML parser in WordPress 7.2
 * reads those slashes as part of each attribute, so links, images and classes
 * are stored damaged. ACF checks the permission immediately before filtering
 * and fires acf/save_post immediately after, so the submitted values are kept
 * at the first point and filtered again, without slashes, at the second.
 *
 * Remove this file once every managed site runs ACF 6.8.13.1 or newer.
 *
 * @package MRNEditorLockdown
 */

defined( 'ABSPATH' ) || exit;

/**
 * Keep the submitted values when ACF is about to filter them.
 *
 * @param bool $allowed Whether the current user may save unfiltered HTML.
 * @return bool Unchanged permission.
 */
function mrn_editor_keep_acf_submission( $allowed ) {
	$filters = ! $allowed && ! function_exists( '_acf_kses_post_deep_slashed' );

	$GLOBALS['mrn_editor_acf_submission'] = $filters ? ( $_POST['acf'] ?? null ) : null; // phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput -- ACF verified the request; values are filtered below before use.
	return $allowed;
}
add_filter( 'acf/allow_unfiltered_html', 'mrn_editor_keep_acf_submission', PHP_INT_MAX );

/**
 * Replace ACF's filtered values with the same values filtered without slashes.
 *
 * @return void
 */
function mrn_editor_filter_acf_submission() {
	$values = $GLOBALS['mrn_editor_acf_submission'] ?? null;
	unset( $GLOBALS['mrn_editor_acf_submission'] );
	if ( null === $values ) {
		return;
	}

	$_POST['acf'] = wp_slash( map_deep( wp_unslash( $values ), 'mrn_editor_filter_acf_value' ) );
}
add_action( 'acf/save_post', 'mrn_editor_filter_acf_submission', PHP_INT_MIN );

/**
 * Apply the WordPress post HTML rules to one unslashed value.
 *
 * Bare ampersands are encoded first, as WordPress did before 7.2. Otherwise a
 * URL containing &region= is stored as &reg;ion=.
 *
 * @param mixed $value Submitted value.
 * @return string
 */
function mrn_editor_filter_acf_value( $value ) {
	return wp_kses_post( is_string( $value ) ? wp_kses_normalize_entities( $value ) : $value );
}
