<?php
/**
 * Add editing affordances to the Stack's logo wall and slider previews.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

/** Preserve source indices because the Stack skips rows without an image. */
function mrn_visual_logos_preview( $html, $row ) {
	$visible = array();
	$labeled = 'labeled' === ( $row['logos_presentation'] ?? '' );
	foreach ( $row['logo_items'] ?? array() as $index => $item ) {
		$image = absint( $item['image'] ?? 0 );
		if ( mrn_base_stack_image_has_content( $image ) || ( $labeled && '' !== ( $item['item_label'] ?? '' ) ) ) {
			$visible[] = $index;
		}
	}

	$tags = new WP_HTML_Tag_Processor( $html );
	$seen = 0;
	while ( $tags->next_tag() ) {
		if ( $tags->has_class( 'mrn-logos-row__item' ) ) {
			if ( ! isset( $visible[ $seen ] ) ) {
				break;
			}
			$index = $visible[ $seen ];
			++$seen;
			$tags->set_attribute( 'data-mrn-logo-index', (string) $index );
			$tags->set_attribute( 'role', 'button' );
			$tags->set_attribute( 'tabindex', '0' );
			$tags->set_attribute( 'draggable', 'true' );
			$tags->set_attribute( 'aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight' );
			/* translators: %d is the position of the logo on the canvas. */
			$tags->set_attribute( 'aria-label', sprintf( __( 'Replace logo %d. Use Alt and the left or right arrow to reorder.', 'mrn-visual-editor' ), $seen ) );
			$tags->set_attribute( 'title', __( 'Click to replace. Drag to reorder, or use Alt and the left or right arrow.', 'mrn-visual-editor' ) );
		} elseif ( $seen && $tags->has_class( 'mrn-logos-row__description' ) ) {
			break;
		} elseif ( $seen && 'A' === $tags->get_tag() ) {
			$tags->remove_attribute( 'href' );
			$tags->remove_attribute( 'target' );
		} elseif ( $seen && 'IMG' === $tags->get_tag() ) {
			$tags->set_attribute( 'draggable', 'false' );
		}
	}

	return count( $visible ) === $seen ? $tags->get_updated_html() : $html;
}

/** Carry the full order so actions can detect stale or partially rendered rows. */
function mrn_visual_add_logo_button( $row ) {
	$ids = array_map( 'absint', array_column( $row['logo_items'] ?? array(), 'image' ) );
	return '<button type="button" class="mrn-visual-add" data-mrn-logo-add="' . esc_attr( implode( ',', $ids ) ) . '">' . esc_html__( 'Add logo', 'mrn-visual-editor' ) . '</button>';
}
