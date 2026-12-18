<?php
/** Comparison stage inside the standard image figure. */

if ( empty( $args['before_image'] ) || empty( $args['after_image'] ) ) {
	return;
}

$before = mrn_base_stack_get_attachment_image( $args['before_image'], 'full' );
$after  = mrn_base_stack_get_attachment_image( $args['after_image'], 'full' );
if ( ! $before || ! $after ) {
	echo $before . $after; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Stack attachment markup.
	return;
}

$size     = mrn_base_stack_get_attachment_image_src( $args['before_image'], 'full' );
if ( ! is_array( $size ) || empty( $size[1] ) || empty( $size[2] ) ) {
	echo $before . $after; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Stack attachment markup.
	return;
}
$ratio    = sprintf( '%d / %d', $size[1], $size[2] );
$position = max( 0, min( 100, (int) ( $args['divider_position'] ?? 50 ) ) );
$left     = trim( (string) ( $args['before_label'] ?? '' ) ) ?: __( 'Before', 'mrn-base-stack' );
$right    = trim( (string) ( $args['after_label'] ?? '' ) ) ?: __( 'After', 'mrn-base-stack' );
$demo     = ! empty( $args['comparison_demo'] );
$deps     = $demo ? array( mrn_base_stack_register_motion_runtime() ) : array();
$script   = '/js/before-after.js';
wp_enqueue_script( 'mrn-base-stack-before-after', get_template_directory_uri() . $script, $deps, filemtime( get_template_directory() . $script ), true );
if ( $demo ) {
	// A previous instance may have registered the script without Motion.
	wp_enqueue_script( $deps[0] );
}
?>
<div class="mrn-compare" style="--comparison-ratio: <?php echo esc_attr( $ratio ); ?>" data-demo="<?php echo $demo ? '1' : '0'; ?>">
	<div class="mrn-compare__pane">
		<?php echo $before; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Stack attachment markup. ?>
		<span><?php echo esc_html( $left ); ?></span>
	</div>
	<div class="mrn-compare__pane">
		<?php echo $after; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Stack attachment markup. ?>
		<span><?php echo esc_html( $right ); ?></span>
	</div>
	<input hidden type="range" min="0" max="100" value="<?php echo esc_attr( $position ); ?>"
		aria-label="<?php echo esc_attr( sprintf( __( 'Compare %1$s and %2$s', 'mrn-base-stack' ), $left, $right ) ); ?>">
	<span class="mrn-compare__handle" aria-hidden="true"></span>
</div>
