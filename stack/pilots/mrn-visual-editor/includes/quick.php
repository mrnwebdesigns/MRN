<?php
/**
 * Canvas-only controls for the native ACF form and Media Library.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

/** Provide separate focus targets for a card's text and photo. */
function mrn_visual_quick_controls( $html, $slug, $row ) {
	if ( ! in_array( $slug, array( 'hero', 'image', 'split', 'cards' ), true ) ) {
		return $html;
	}
	$tags = new WP_HTML_Tag_Processor( $html );
	$card = -1;
	while ( $tags->next_tag() ) {
		$label = '';
		$image = $tags->has_class( 'mrn-image-content-row__media' ) || $tags->has_class( 'mrn-hero__media' );
		if ( 'cards' === $slug ) {
			if ( $tags->has_class( 'mrn-card-row__item' ) ) {
				++$card;
			}
			$image = $tags->has_class( 'mrn-card-row__image' );
			if ( $card >= 0 && ( $image || $tags->has_class( 'mrn-card-row__content' ) ) ) {
				$tags->set_attribute( 'data-mrn-card', (string) $card );
				/* translators: %d is a card's position in the grid. */
				$label = sprintf( __( 'Edit card %d', 'mrn-visual-editor' ), $card + 1 );
			}
		}
		if ( $image ) {
			$tags->set_attribute( 'data-mrn-pick', 'image' );
			$label = __( 'Replace image', 'mrn-visual-editor' );
		}
		if ( $label ) {
			$tags->set_attribute( 'role', 'button' );
			$tags->set_attribute( 'aria-label', $label );
			$tags->set_attribute( 'tabindex', '0' );
		}
	}
	// The theme omits empty rows. Never guess which repeater item was omitted.
	if ( 'cards' === $slug && $card + 1 !== count( $row['card_items'] ) ) {
		return $html;
	}
	return $tags->get_updated_html();
}
