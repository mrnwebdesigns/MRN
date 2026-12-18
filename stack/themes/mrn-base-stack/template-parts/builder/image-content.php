<?php
/**
 * Builder row: Image content.
 *
 * @package mrn-base-stack
 */

$context             = is_array( $args ?? null ) ? $args : array();
$row                 = isset( $context['row'] ) && is_array( $context['row'] ) ? $context['row'] : array();
$label               = isset( $row['label'] ) ? trim( (string) $row['label'] ) : '';
$label_tag           = function_exists( 'mrn_base_stack_normalize_text_tag' ) ? mrn_base_stack_normalize_text_tag( $row['label_tag'] ?? '', 'p' ) : 'p';
$heading             = isset( $row['heading'] ) ? trim( (string) $row['heading'] ) : '';
$heading_tag         = function_exists( 'mrn_base_stack_normalize_text_tag' ) ? mrn_base_stack_normalize_text_tag( $row['heading_tag'] ?? '', 'h2' ) : 'h2';
$subheading          = isset( $row['subheading'] ) ? trim( (string) $row['subheading'] ) : '';
$subheading_tag      = function_exists( 'mrn_base_stack_normalize_text_tag' ) ? mrn_base_stack_normalize_text_tag( $row['subheading_tag'] ?? '', 'p' ) : 'p';
$content             = isset( $row['content'] ) ? (string) $row['content'] : '';
$image               = $row['image'] ?? null;
$background_color    = isset( $row['background_color'] ) ? trim( (string) $row['background_color'] ) : '';
$bottom_accent       = ! empty( $row['bottom_accent'] );
$accent_slug         = isset( $row['bottom_accent_style'] ) ? (string) $row['bottom_accent_style'] : '';
$legacy_full_width   = ! empty( $row['full_width'] );
$image_position      = isset( $row['image_position'] ) ? sanitize_key( (string) $row['image_position'] ) : 'top';
$image_size          = isset( $row['image_size'] ) ? sanitize_key( (string) $row['image_size'] ) : 'contained';
$image_alignment     = isset( $row['image_alignment'] ) ? sanitize_key( (string) $row['image_alignment'] ) : 'center';
$image_caption_src   = isset( $row['image_caption_source'] ) ? sanitize_key( (string) $row['image_caption_source'] ) : 'none';
$image_caption_style = isset( $row['image_caption_style'] ) ? sanitize_key( (string) $row['image_caption_style'] ) : 'under';
$width_value         = $row['section_width'] ?? ( $legacy_full_width ? 'full-width' : '' );
$width_layers        = function_exists( 'mrn_base_stack_get_section_width_layers' )
	? mrn_base_stack_get_section_width_layers( $width_value, 'wide', 'full-width' )
	: array(
		'width'           => $legacy_full_width ? 'full-width' : 'wide',
		'section_class'   => $legacy_full_width ? 'mrn-layout-section--full' : 'mrn-layout-section--contained',
		'container_class' => $legacy_full_width ? 'mrn-layout-container--full' : 'mrn-layout-container--wide',
	);

if ( ! in_array( $image_position, array( 'top', 'bottom' ), true ) ) {
	$image_position = 'top';
}

if ( ! in_array( $image_size, array( 'contained', 'cover' ), true ) ) {
	$image_size = 'contained';
}

if ( ! in_array( $image_alignment, array( 'left', 'center', 'right' ), true ) ) {
	$image_alignment = 'center';
}

if ( ! in_array( $image_caption_src, array( 'none', 'attachment', 'custom' ), true ) ) {
	$image_caption_src = 'none';
}

if ( ! in_array( $image_caption_style, array( 'under', 'inside' ), true ) ) {
	$image_caption_style = 'under';
}

$has_image     = function_exists( 'mrn_base_stack_image_has_content' ) ? mrn_base_stack_image_has_content( $image ) : false;
$column_gallery_markup = mrn_base_stack_get_column_gallery_markup( $row );
$image_stage_attributes = mrn_base_stack_get_image_stage_attributes( $row );
$overlay_media_raw = $row['image_overlay_media'] ?? 0;
$overlay_media_id = is_scalar( $overlay_media_raw ) && ctype_digit( (string) $overlay_media_raw ) ? (int) $overlay_media_raw : 0;
$overlay_media_url = $overlay_media_id > 0 && 'attachment' === get_post_type( $overlay_media_id ) && str_starts_with( (string) get_post_mime_type( $overlay_media_id ), 'image/' ) ? wp_get_attachment_url( $overlay_media_id ) : '';
$has_image = $has_image || '' !== $column_gallery_markup;
$image_caption = '';

if ( $has_image && 'attachment' === $image_caption_src && function_exists( 'mrn_base_stack_get_image_attachment_id' ) ) {
	$image_attachment_id = mrn_base_stack_get_image_attachment_id( $image );
	$attachment_caption  = $image_attachment_id > 0 ? wp_get_attachment_caption( $image_attachment_id ) : '';
	$image_caption       = is_string( $attachment_caption ) ? trim( $attachment_caption ) : '';
} elseif ( $has_image && 'custom' === $image_caption_src && isset( $row['image_caption'] ) ) {
	$image_caption = trim( (string) $row['image_caption'] );
}

$image_caption_markup = '';
if ( '' !== $image_caption ) {
	$image_caption_markup = function_exists( 'mrn_base_stack_format_heading_inline_html' ) ? mrn_base_stack_format_heading_inline_html( $image_caption ) : esc_html( $image_caption );
}

$figure_classes = array(
	'mrn-image-content-row__figure',
	'mrn-image-content-row__figure--caption-' . sanitize_html_class( $image_caption_style ),
);

$content_links = array();
if ( function_exists( 'mrn_rbl_get_content_links' ) ) {
	$content_links = mrn_rbl_get_content_links(
		$row,
		array(
			'max' => 4,
		)
	);
}

if ( '' === $label && '' === $heading && '' === $subheading && '' === trim( wp_strip_all_tags( $content ) ) && empty( $content_links ) && ! $has_image ) {
	return;
}

$section_classes = array(
	'mrn-content-builder__row',
	'mrn-content-builder__row--image-content',
	'mrn-content-builder__row--image-content-position-' . sanitize_html_class( $image_position ),
	'mrn-content-builder__row--image-content-size-' . sanitize_html_class( $image_size ),
	'mrn-content-builder__row--image-content-align-' . sanitize_html_class( $image_alignment ),
);

if ( '767' === ( $row['image_row_spacing_mobile_breakpoint'] ?? '' ) ) { $section_classes[] = 'has-image-row-spacing-at-767'; }

$section_styles = array();
if ( '' !== $background_color && function_exists( 'mrn_site_colors_get_css_var' ) ) {
	$section_styles[] = '--mrn-image-content-row-bg: var(' . mrn_site_colors_get_css_var( $background_color ) . ')';
}

$display_contract  = function_exists( 'mrn_base_stack_get_builder_display_contract' ) ? mrn_base_stack_get_builder_display_contract( $row, 'image_content' ) : array(
	'classes'    => array(),
	'attributes' => array(),
);
$accent_contract   = function_exists( 'mrn_base_stack_get_builder_accent_contract' ) ? mrn_base_stack_get_builder_accent_contract( $bottom_accent, $accent_slug ) : array(
	'classes'    => $bottom_accent ? array( 'has-bottom-accent' ) : array(),
	'attributes' => array(),
);
$motion_contract   = function_exists( 'mrn_base_stack_get_builder_motion_contract' ) ? mrn_base_stack_get_builder_motion_contract( $row ) : array(
	'classes'    => array(),
	'attributes' => array(),
);
$section_classes   = function_exists( 'mrn_base_stack_merge_builder_section_classes' ) ? mrn_base_stack_merge_builder_section_classes( $section_classes, $display_contract ) : $section_classes;
$section_classes   = function_exists( 'mrn_base_stack_merge_builder_section_classes' ) ? mrn_base_stack_merge_builder_section_classes( $section_classes, $accent_contract ) : $section_classes;
$section_classes   = function_exists( 'mrn_base_stack_merge_builder_section_classes' ) ? mrn_base_stack_merge_builder_section_classes( $section_classes, $motion_contract ) : $section_classes;
$section_attrs     = isset( $display_contract['attributes'] ) && is_array( $display_contract['attributes'] ) ? $display_contract['attributes'] : array();
$section_attrs     = function_exists( 'mrn_base_stack_merge_builder_attributes' ) ? mrn_base_stack_merge_builder_attributes( $section_attrs, isset( $accent_contract['attributes'] ) && is_array( $accent_contract['attributes'] ) ? $accent_contract['attributes'] : array() ) : array_merge( $section_attrs, isset( $accent_contract['attributes'] ) && is_array( $accent_contract['attributes'] ) ? $accent_contract['attributes'] : array() );
$section_attrs     = function_exists( 'mrn_base_stack_merge_builder_attributes' ) ? mrn_base_stack_merge_builder_attributes( $section_attrs, isset( $motion_contract['attributes'] ) && is_array( $motion_contract['attributes'] ) ? $motion_contract['attributes'] : array() ) : array_merge( $section_attrs, isset( $motion_contract['attributes'] ) && is_array( $motion_contract['attributes'] ) ? $motion_contract['attributes'] : array() );
$frame_contract = mrn_base_stack_get_content_frame_contract( $row, 'image_content' );
$section_classes = mrn_base_stack_merge_builder_section_classes( $section_classes, $frame_contract );
if ( 'framed-zoom' === ( $row['image_presentation'] ?? '' ) && '' !== $image_stage_attributes ) { $section_classes[] = 'has-framed-image-stage'; }
if ( in_array( 'has-framed-image-stage', $section_classes, true ) && 'cover' === ( $row['image_stage_sizing'] ?? '' ) ) { $section_classes[] = 'has-image-stage-cover'; }
if ( ( in_array( 'has-image-frame', $section_classes, true ) || in_array( 'has-framed-image-stage', $section_classes, true ) ) && '' === $label && '' === $heading && '' === $subheading && '' === trim( wp_strip_all_tags( $content ) ) && empty( $content_links ) ) { $section_classes[] = 'has-image-only-frame'; }
$image_source_size = ( in_array( 'has-image-fill-media', $section_classes, true ) || in_array( 'has-image-natural-media', $section_classes, true ) || in_array( 'has-framed-image-stage', $section_classes, true ) ) ? 'full' : 'mrn-content-media';
$image_attributes = array();
if ( ( in_array( 'has-image-frame', $section_classes, true ) || in_array( 'has-image-only-frame', $section_classes, true ) || in_array( 'has-image-natural-media', $section_classes, true ) ) && in_array( $row['image_presentation'] ?? 'standard', array( 'standard', 'scroll-drift', 'framed-zoom' ), true ) ) {
	// Keep WordPress auto-sizes containment proportional to the requested media.
	$dimensions = mrn_base_stack_get_attachment_image_src( $image, $image_source_size );
	if ( is_array( $dimensions ) && (int) $dimensions[1] > 0 && (int) $dimensions[2] > 0 ) { $image_attributes['style'] = sprintf( 'aspect-ratio:auto %d / %d', (int) $dimensions[1], (int) $dimensions[2] ); }
}
$section_attrs = mrn_base_stack_merge_builder_attributes( $section_attrs, $frame_contract['attributes'] );
$attribution_contract = mrn_base_stack_get_image_attribution_contract( $row );
$section_classes = mrn_base_stack_merge_builder_section_classes( $section_classes, $attribution_contract );
$section_attrs = mrn_base_stack_merge_builder_attributes( $section_attrs, $attribution_contract['attributes'] );
$image_markers_markup = $has_image ? mrn_base_stack_get_image_markers_markup( $row ) : '';
if ( '' !== $image_markers_markup ) { $figure_classes[] = 'has-image-markers'; }
$section_attr_html = function_exists( 'mrn_base_stack_get_html_attributes' ) ? mrn_base_stack_get_html_attributes( $section_attrs ) : '';
$surface_style     = function_exists( 'mrn_base_stack_get_inline_style_attribute' ) ? mrn_base_stack_get_inline_style_attribute( $section_styles ) : implode( '; ', $section_styles );
$is_full_width     = 'full-width' === ( $width_layers['width'] ?? '' );
echo function_exists( 'mrn_base_stack_get_builder_anchor_markup' ) ? mrn_base_stack_get_builder_anchor_markup( $row ) : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Anchor markup is escaped in the helper.
?>
<section class="<?php echo esc_attr( implode( ' ', $section_classes ) ); ?>"<?php echo '' !== $section_attr_html ? ' ' . $section_attr_html : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
	<div class="mrn-layout-section mrn-layout-section--image-content <?php echo esc_attr( $width_layers['section_class'] ); ?><?php echo $is_full_width ? ' mrn-layout-surface' : ''; ?>"<?php echo $is_full_width && '' !== $surface_style ? ' style="' . esc_attr( $surface_style ) . '"' : ''; ?>>
		<div class="mrn-layout-container <?php echo esc_attr( $width_layers['container_class'] ); ?><?php echo ! $is_full_width ? ' mrn-layout-surface' : ''; ?>"<?php echo ! $is_full_width && '' !== $surface_style ? ' style="' . esc_attr( $surface_style ) . '"' : ''; ?>>
			<div class="mrn-layout-grid mrn-layout-grid--image-content mrn-layout-grid--media-stack mrn-image-content-row__inner">
				<div class="mrn-layout-content mrn-layout-content--text mrn-layout-content--media-stack-text mrn-image-content-row__content mrn-ui__body">
					<div class="mrn-image-content-row__content-inner">
						<?php if ( '' !== $label || '' !== $heading || '' !== $subheading ) : ?>
							<div class="mrn-ui__head">
								<?php if ( '' !== $label ) : ?>
									<<?php echo esc_html( $label_tag ); ?> class="mrn-ui__label"><?php echo function_exists( 'mrn_base_stack_format_heading_inline_html' ) ? mrn_base_stack_format_heading_inline_html( $label ) : esc_html( $label ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></<?php echo esc_html( $label_tag ); ?>>
								<?php endif; ?>

								<?php if ( '' !== $heading ) : ?>
									<<?php echo esc_html( $heading_tag ); ?> class="mrn-ui__heading"><?php echo function_exists( 'mrn_base_stack_format_heading_inline_html' ) ? mrn_base_stack_format_heading_inline_html( $heading ) : esc_html( $heading ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></<?php echo esc_html( $heading_tag ); ?>>
								<?php endif; ?>

								<?php if ( '' !== $subheading ) : ?>
									<<?php echo esc_html( $subheading_tag ); ?> class="mrn-ui__sub"><?php echo function_exists( 'mrn_base_stack_format_heading_inline_html' ) ? mrn_base_stack_format_heading_inline_html( $subheading ) : esc_html( $subheading ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></<?php echo esc_html( $subheading_tag ); ?>>
								<?php endif; ?>
							</div>
						<?php endif; ?>

					<?php if ( '' !== trim( $content ) ) : ?>
							<div class="mrn-image-content-row__text mrn-ui__text">
							<?php echo apply_filters( 'the_content', $content ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						</div>
					<?php endif; ?>

					<?php if ( ! empty( $content_links ) ) : ?>
							<div class="mrn-image-content-row__link-wrap">
							<?php foreach ( $content_links as $content_link ) : ?>
								<?php
								if ( ! is_array( $content_link ) ) {
									continue;
								}

								$link_url           = isset( $content_link['url'] ) ? (string) $content_link['url'] : '';
								$link_text          = isset( $content_link['text'] ) ? (string) $content_link['text'] : '';
								$link_style         = isset( $content_link['link_style'] ) && in_array( $content_link['link_style'], array( 'link', 'button' ), true ) ? (string) $content_link['link_style'] : 'link';
								$link_tag           = function_exists( 'mrn_rbl_get_content_link_tag_name' ) ? mrn_rbl_get_content_link_tag_name( $content_link ) : 'a';
								$link_attr_html     = function_exists( 'mrn_rbl_get_content_link_html_attributes' ) ? mrn_rbl_get_content_link_html_attributes( $content_link ) : '';
								$link_class_names   = 'mrn-ui__link ' . ( 'button' === $link_style ? 'mrn-ui__link--button' : 'mrn-ui__link--text' );
								$link_icon_markup   = function_exists( 'mrn_base_stack_get_button_link_icon_markup' )
									? mrn_base_stack_get_button_link_icon_markup( $content_link )
									: '';
								$link_icon_position = function_exists( 'mrn_base_stack_get_button_link_icon_position' )
									? mrn_base_stack_get_button_link_icon_position( $content_link )
									: 'left';

								if ( function_exists( 'mrn_rbl_get_content_link_custom_class_names' ) ) {
									$link_custom_classes = mrn_rbl_get_content_link_custom_class_names( $content_link );
									if ( '' !== $link_custom_classes ) {
										$link_class_names .= ' ' . $link_custom_classes;
									}
								}
								?>
								<<?php echo esc_html( $link_tag ); ?>
									class="<?php echo esc_attr( trim( $link_class_names ) ); ?>"
									<?php echo '' !== $link_attr_html ? $link_attr_html : 'href="' . esc_url( $link_url ) . '"'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
								>
								<?php
								$link_label = '' !== $link_text ? $link_text : $link_url;
									echo wp_kses_post(
										function_exists( 'mrn_base_stack_get_compact_link_label_markup' )
											? mrn_base_stack_get_compact_link_label_markup( $link_label, $link_icon_markup, $link_icon_position )
											: esc_html( $link_label )
									);
								?>
							</<?php echo esc_html( $link_tag ); ?>>
							<?php endforeach; ?>
						</div>
					<?php endif; ?>
				</div>
			</div>

				<?php if ( $has_image ) : ?>
					<div class="mrn-layout-content mrn-layout-content--media mrn-layout-content--media-stack-media mrn-image-content-row__media mrn-ui__media">
						<figure class="<?php echo esc_attr( implode( ' ', $figure_classes ) ); ?>" <?php echo $image_stage_attributes; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Escaped attribute helper. ?>>
							<?php if ( ! empty( $context['comparison'] ) ) : ?>
								<?php get_template_part( 'template-parts/builder/before-after', null, $row ); ?>
							<?php else : ?>
								<?php echo function_exists( 'mrn_base_stack_get_attachment_image' ) ? mrn_base_stack_wrap_image_action( mrn_base_stack_get_attachment_image( $image, $image_source_size, $image_attributes ), $row, $image ) : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
							<?php endif; ?>
							<?php echo $image_markers_markup; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Marker media and attributes are escaped by the shared helper. ?>
							<?php echo $column_gallery_markup; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Gallery images escaped by the Stack image helper. ?>
							<?php if ( ! empty( $row['image_overlay'] ) && '' !== $image_stage_attributes && in_array( $row['image_presentation'] ?? '', array( 'scroll-zoom', 'tilted-gallery' ), true ) ) : ?><span class="mrn-image-stage__overlay<?php echo $overlay_media_url ? ' mrn-image-stage__overlay--media' : ''; ?>" aria-hidden="true"><?php if ( $overlay_media_url ) : ?><img src="<?php echo esc_url( $overlay_media_url ); ?>" alt="" loading="eager" decoding="async"><?php endif; ?></span><?php endif; ?>
							<?php if ( '' !== $image_caption_markup ) : ?>
								<figcaption class="mrn-image-content-row__caption"><?php echo $image_caption_markup; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></figcaption>
							<?php endif; ?>
						</figure>
					</div>
				<?php endif; ?>
			</div>
		</div>
	</div>
</section>
