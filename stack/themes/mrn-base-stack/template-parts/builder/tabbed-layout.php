<?php
/**
 * Builder row: Tabbed Layout.
 *
 * @package mrn-base-stack
 */

$context            = is_array( $args ?? null ) ? $args : array();
$row                = isset( $context['row'] ) && is_array( $context['row'] ) ? $context['row'] : array();
$context_post_id    = isset( $context['post_id'] ) ? (int) $context['post_id'] : get_the_ID();
$row_index          = isset( $context['index'] ) ? (int) $context['index'] : 0;
$label              = isset( $row['label'] ) ? trim( (string) $row['label'] ) : '';
$label_tag          = function_exists( 'mrn_base_stack_normalize_text_tag' ) ? mrn_base_stack_normalize_text_tag( $row['label_tag'] ?? '', 'p' ) : 'p';
$heading            = isset( $row['heading'] ) ? trim( (string) $row['heading'] ) : '';
$heading_tag        = function_exists( 'mrn_base_stack_normalize_text_tag' ) ? mrn_base_stack_normalize_text_tag( $row['heading_tag'] ?? '', 'h2' ) : 'h2';
$subheading         = isset( $row['subheading'] ) ? trim( (string) $row['subheading'] ) : '';
$subheading_tag     = function_exists( 'mrn_base_stack_normalize_text_tag' ) ? mrn_base_stack_normalize_text_tag( $row['subheading_tag'] ?? '', 'p' ) : 'p';
$tab_items          = isset( $row['tabs'] ) && is_array( $row['tabs'] ) ? $row['tabs'] : array();
$background_color   = isset( $row['background_color'] ) ? trim( (string) $row['background_color'] ) : '';
$legacy_orientation = isset( $row['tab_orientation'] ) ? sanitize_key( (string) $row['tab_orientation'] ) : '';
$tab_position       = function_exists( 'mrn_base_stack_normalize_tabbed_layout_position' ) ? mrn_base_stack_normalize_tabbed_layout_position( $row['tab_position'] ?? '', $legacy_orientation ) : sanitize_key( (string) ( $row['tab_position'] ?? '' ) );
$tab_style          = function_exists( 'mrn_base_stack_normalize_tabbed_layout_tab_style' ) ? mrn_base_stack_normalize_tabbed_layout_tab_style( $row['tab_style'] ?? '' ) : sanitize_key( (string) ( $row['tab_style'] ?? 'pill' ) );
$tab_orientation    = 0 === strpos( $tab_position, 'left-' ) ? 'vertical' : 'horizontal';
$equal_heights      = ! empty( $row['equal_panel_heights'] );
$switch_effect      = isset( $row['tab_switch_effect'] ) ? sanitize_key( (string) $row['tab_switch_effect'] ) : 'instant';
$mobile_accordion   = 'accordion' === ( $row['tab_mobile_behavior'] ?? '' );
$mobile_cards       = 'cards' === ( $row['tab_mobile_behavior'] ?? '' );
$mobile_breakpoint  = '991' === ( $row['tab_mobile_breakpoint'] ?? '' ) ? '991' : '767';
// A phone accordion or card row keeps a Fade switch (a CSS fade on the active panel); the other effects need the tab strip.
if ( $mobile_accordion || $mobile_cards ) { $switch_effect = 'fade' === $switch_effect ? 'fade' : 'instant'; $equal_heights = false; }
$uses_slider        = 'slide' === $switch_effect;
$bottom_accent      = ! empty( $row['bottom_accent'] );
$accent_slug        = isset( $row['bottom_accent_style'] ) ? (string) $row['bottom_accent_style'] : '';
$width_layers       = function_exists( 'mrn_base_stack_get_section_width_layers' )
	? mrn_base_stack_get_section_width_layers( $row['section_width'] ?? '', 'wide', 'wide' )
	: array(
		'width'           => 'wide',
		'section_class'   => 'mrn-layout-section--contained',
		'container_class' => 'mrn-layout-container--wide',
	);
$layout_uid         = function_exists( 'wp_unique_id' )
	? wp_unique_id( 'mrn-tabbed-layout-' . absint( $context_post_id ) . '-' . absint( $row_index ) . '-' )
	: 'mrn-tabbed-layout-' . absint( $context_post_id ) . '-' . absint( $row_index ) . '-' . wp_generate_password( 6, false, false );
$rendered_tabs      = array();
$has_tab_icons      = false;

foreach ( $tab_items as $tab_index => $tab_item ) {
	if ( ! is_array( $tab_item ) ) {
		continue;
	}

	$tab_label     = isset( $tab_item['tab_label'] ) ? trim( (string) $tab_item['tab_label'] ) : '';
	$icon_markup   = function_exists( 'mrn_base_stack_get_button_link_icon_markup' ) ? mrn_base_stack_get_button_link_icon_markup( $tab_item ) : '';
	$icon_position = function_exists( 'mrn_base_stack_get_button_link_icon_position' ) ? mrn_base_stack_get_button_link_icon_position( $tab_item ) : 'left';
	$panel_rows    = isset( $tab_item['panel_rows'] ) && is_array( $tab_item['panel_rows'] ) ? $tab_item['panel_rows'] : array();
	$panel_row     = ! empty( $panel_rows[0] ) && is_array( $panel_rows[0] ) ? $panel_rows[0] : array();

	if ( empty( $panel_row ) ) {
		continue;
	}

	$panel_index = function_exists( 'mrn_base_stack_get_nested_builder_row_index' )
		? mrn_base_stack_get_nested_builder_row_index( $row_index, $tab_index, 0 )
		: ( ( absint( $row_index ) + 1 ) * 10000 ) + ( ( absint( $tab_index ) + 1 ) * 100 );

	ob_start();
	if ( function_exists( 'mrn_base_stack_render_builder_row' ) ) {
		mrn_base_stack_render_builder_row( $panel_row, $context_post_id, $panel_index );
	}
	$panel_markup = trim( (string) ob_get_clean() );

	if ( '' === $panel_markup ) {
		continue;
	}

	$accessible_label = '' !== $tab_label ? wp_strip_all_tags( $tab_label ) : sanitize_text_field( (string) ( $tab_item['tab_accessible_label'] ?? '' ) );
	if ( '' === $accessible_label ) {
		/* translators: %d: Tab number. */
		$accessible_label = sprintf( esc_html__( 'Tab %d', 'mrn-base-stack' ), (int) $tab_index + 1 );
	}

	if ( '' !== $icon_markup ) {
		$has_tab_icons = true;
	}

	$rendered_tabs[] = array(
		'button_id'        => $layout_uid . 'tab-' . ( (int) $tab_index + 1 ),
		'drawer_id'        => $layout_uid . 'drawer-' . ( (int) $tab_index + 1 ),
		'panel_id'         => $layout_uid . 'panel-' . ( (int) $tab_index + 1 ),
		'label'            => $tab_label,
		'accessible_label' => $accessible_label,
		'icon_markup'      => $icon_markup,
		'icon_position'    => $icon_position,
		'has_icon'         => '' !== $icon_markup,
		'is_icon_only'     => '' !== $icon_markup && '' === $tab_label,
		'markup'           => $panel_markup,
	);
}

if ( empty( $rendered_tabs ) ) {
	return;
}

$section_classes = array(
	'mrn-content-builder__row',
	'mrn-content-builder__row--tabbed-layout',
);
$section_styles  = array();

if ( ! in_array( $tab_position, array( 'top-left', 'top-center', 'top-right', 'left-top', 'left-center', 'left-bottom' ), true ) ) {
	$tab_position    = 'top-left';
	$tab_orientation = 'horizontal';
}

if ( ! in_array( $tab_style, array( 'link', 'text-dividers', 'underline', 'underline-track', 'pill', 'soft-pill', 'button', 'segmented', 'filled', 'filled-segmented', 'tab' ), true ) ) {
	$tab_style = 'pill';
}

$switch_effect_choices = mrn_base_stack_get_tab_switch_effect_choices();
if ( ! isset( $switch_effect_choices[ $switch_effect ] ) ) {
	$switch_effect = 'instant';
}

if ( $has_tab_icons ) {
	$section_classes[] = 'mrn-content-builder__row--tabbed-layout-has-icons';
}

if ( '' !== $background_color && function_exists( 'mrn_site_colors_get_css_var' ) ) {
	$section_styles[] = '--mrn-tabbed-layout-row-bg: var(' . mrn_site_colors_get_css_var( $background_color ) . ')';
}

$display_contract  = function_exists( 'mrn_base_stack_get_builder_display_contract' ) ? mrn_base_stack_get_builder_display_contract( $row, 'tabbed_layout' ) : array(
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
$section_attrs     = function_exists( 'mrn_base_stack_merge_builder_attributes' )
	? mrn_base_stack_merge_builder_attributes( $section_attrs, isset( $accent_contract['attributes'] ) && is_array( $accent_contract['attributes'] ) ? $accent_contract['attributes'] : array() )
	: array_merge( $section_attrs, isset( $accent_contract['attributes'] ) && is_array( $accent_contract['attributes'] ) ? $accent_contract['attributes'] : array() );
$section_attrs     = function_exists( 'mrn_base_stack_merge_builder_attributes' )
	? mrn_base_stack_merge_builder_attributes( $section_attrs, isset( $motion_contract['attributes'] ) && is_array( $motion_contract['attributes'] ) ? $motion_contract['attributes'] : array() )
	: array_merge( $section_attrs, isset( $motion_contract['attributes'] ) && is_array( $motion_contract['attributes'] ) ? $motion_contract['attributes'] : array() );
$frame_contract = function_exists( 'mrn_base_stack_get_tabs_frame_contract' ) ? mrn_base_stack_get_tabs_frame_contract( $row ) : array( 'classes' => array(), 'attributes' => array() );
$section_classes = mrn_base_stack_merge_builder_section_classes( $section_classes, $frame_contract );
$section_attrs = mrn_base_stack_merge_builder_attributes( $section_attrs, $frame_contract['attributes'] );
$inactive_filter_id = $layout_uid . 'inactive-filter';
if ( in_array( 'has-muted-tab-icons', $section_classes, true ) ) { $section_attrs = mrn_base_stack_merge_builder_attributes( $section_attrs, array( 'style' => '--mrn-tab-inactive-filter:url(#' . $inactive_filter_id . ')' ) ); }
$section_attr_html = function_exists( 'mrn_base_stack_get_html_attributes' ) ? mrn_base_stack_get_html_attributes( $section_attrs ) : '';
$surface_style     = function_exists( 'mrn_base_stack_get_inline_style_attribute' ) ? mrn_base_stack_get_inline_style_attribute( $section_styles ) : implode( '; ', $section_styles );
$is_full_width     = 'full-width' === ( $width_layers['width'] ?? '' );
$tablist_label     = '' !== $heading ? wp_strip_all_tags( $heading ) : esc_html__( 'Tabbed content', 'mrn-base-stack' );
$root_classes      = array(
	'mrn-tabbed-layout',
	'mrn-tabbed-layout--orientation-' . sanitize_html_class( $tab_orientation ),
	'mrn-tabbed-layout--position-' . sanitize_html_class( $tab_position ),
	'mrn-tabbed-layout--tab-style-' . sanitize_html_class( $tab_style ),
	'mrn-tabbed-layout--transition-' . sanitize_html_class( $switch_effect ),
);

if ( $mobile_accordion ) { $root_classes[] = 'has-tab-mobile-accordion'; }
if ( $mobile_cards ) { $root_classes[] = 'has-tab-mobile-cards'; }

if ( $equal_heights ) {
	$root_classes[] = 'mrn-tabbed-layout--equal-heights';
}

echo function_exists( 'mrn_base_stack_get_builder_anchor_markup' ) ? mrn_base_stack_get_builder_anchor_markup( $row ) : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Anchor markup is escaped in the helper.
?>
<section class="<?php echo esc_attr( implode( ' ', $section_classes ) ); ?>"<?php echo '' !== $section_attr_html ? ' ' . $section_attr_html : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
	<?php if ( $mobile_accordion ) : ?>
		<noscript><style>html [data-mrn-tabbed-layout][data-mrn-tab-accordion] .mrn-tabbed-layout__nav-wrap{display:none}html [data-mrn-tabbed-layout][data-mrn-tab-accordion] .mrn-tabbed-layout__summary{display:flex}</style></noscript>
	<?php endif; ?>
	<?php if ( in_array( 'has-muted-tab-icons', $section_classes, true ) ) : ?>
		<svg class="mrn-tabbed-layout__filters" width="0" height="0" aria-hidden="true" focusable="false"><defs><filter id="<?php echo esc_attr( $inactive_filter_id ); ?>" color-interpolation-filters="sRGB"><feFlood style="flood-color:var(--mrn-tab-inactive-icon-color, currentColor)"/><feComposite in2="SourceAlpha" operator="in"/></filter></defs></svg>
	<?php endif; ?>
	<div class="<?php echo esc_attr( implode( ' ', $root_classes ) ); ?>" data-mrn-tabbed-layout<?php if ( $mobile_accordion ) : ?> data-mrn-tab-accordion="<?php echo esc_attr( $mobile_breakpoint ); ?>"<?php endif; ?><?php if ( $mobile_cards ) : ?> data-mrn-tab-cards="<?php echo esc_attr( $mobile_breakpoint ); ?>"<?php endif; ?> data-mrn-equal-panel-heights="<?php echo $equal_heights ? 'true' : 'false'; ?>">
		<div class="mrn-layout-section mrn-layout-section--tabbed-layout <?php echo esc_attr( $width_layers['section_class'] ); ?><?php echo $is_full_width ? ' mrn-layout-surface' : ''; ?>"<?php echo $is_full_width && '' !== $surface_style ? ' style="' . esc_attr( $surface_style ) . '"' : ''; ?>>
			<div class="mrn-layout-container <?php echo esc_attr( $width_layers['container_class'] ); ?><?php echo ! $is_full_width ? ' mrn-layout-surface' : ''; ?>"<?php echo ! $is_full_width && '' !== $surface_style ? ' style="' . esc_attr( $surface_style ) . '"' : ''; ?>>
				<div class="mrn-layout-grid mrn-layout-grid--tabbed-layout mrn-ui__body">
					<?php if ( '' !== $label || '' !== $heading || '' !== $subheading ) : ?>
						<header class="mrn-layout-content mrn-layout-content--text mrn-tabbed-layout__header mrn-ui__head">
							<?php if ( '' !== $label ) : ?>
								<<?php echo esc_html( $label_tag ); ?> class="mrn-ui__label"><?php echo function_exists( 'mrn_base_stack_format_heading_inline_html' ) ? mrn_base_stack_format_heading_inline_html( $label ) : esc_html( $label ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></<?php echo esc_html( $label_tag ); ?>>
							<?php endif; ?>
							<?php if ( '' !== $heading ) : ?>
								<<?php echo esc_html( $heading_tag ); ?> class="mrn-ui__heading"><?php echo function_exists( 'mrn_base_stack_format_heading_inline_html' ) ? mrn_base_stack_format_heading_inline_html( $heading ) : esc_html( $heading ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></<?php echo esc_html( $heading_tag ); ?>>
							<?php endif; ?>
							<?php if ( '' !== $subheading ) : ?>
								<<?php echo esc_html( $subheading_tag ); ?> class="mrn-ui__sub"><?php echo function_exists( 'mrn_base_stack_format_heading_inline_html' ) ? mrn_base_stack_format_heading_inline_html( $subheading ) : esc_html( $subheading ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></<?php echo esc_html( $subheading_tag ); ?>>
							<?php endif; ?>
						</header>
					<?php endif; ?>

					<div class="mrn-tabbed-layout__body">
							<div class="mrn-tabbed-layout__nav-wrap">
								<div class="mrn-tabbed-layout__nav" role="tablist" aria-label="<?php echo esc_attr( $tablist_label ); ?>">
									<?php foreach ( $rendered_tabs as $tab_index => $tab_item ) : ?>
										<?php
										$button_classes = array( 'mrn-tabbed-layout__tab' );

										if ( ! empty( $tab_item['has_icon'] ) ) {
											$button_classes[] = 'mrn-tabbed-layout__tab--has-icon';
										}

										if ( ! empty( $tab_item['is_icon_only'] ) ) {
											$button_classes[] = 'mrn-tabbed-layout__tab--icon-only';
										}

										if ( 0 === $tab_index ) {
											$button_classes[] = 'is-active';
										}
										?>
										<button
											id="<?php echo esc_attr( $tab_item['button_id'] ); ?>"
											class="<?php echo esc_attr( implode( ' ', $button_classes ) ); ?>"
											type="button"
											role="tab"
											aria-selected="<?php echo 0 === $tab_index ? 'true' : 'false'; ?>"
											aria-controls="<?php echo esc_attr( $tab_item['panel_id'] ); ?>"
											tabindex="<?php echo 0 === $tab_index ? '0' : '-1'; ?>"
											data-mrn-tab-button
										>
											<?php if ( '' !== $tab_item['label'] ) : ?>
												<span class="mrn-tabbed-layout__tab-label">
													<?php
													echo function_exists( 'mrn_base_stack_get_compact_link_label_markup' )
														? mrn_base_stack_get_compact_link_label_markup( $tab_item['label'], (string) $tab_item['icon_markup'], (string) $tab_item['icon_position'] ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icon helper returns escaped markup and label helper escapes the label.
														: esc_html( $tab_item['label'] );
													?>
												</span>
											<?php else : ?>
												<?php echo $tab_item['icon_markup']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icon markup is escaped in shared helper output. ?>
												<span class="screen-reader-text"><?php echo esc_html( $tab_item['accessible_label'] ); ?></span>
											<?php endif; ?>
										</button>
									<?php endforeach; ?>
								</div>
							</div>

							<div class="mrn-tabbed-layout__panels<?php echo $uses_slider ? ' mrn-tabbed-layout__panels--slider splide' : ''; ?>"<?php echo $uses_slider ? ' data-mrn-tab-slider' : ''; ?>>
								<?php if ( $uses_slider ) : ?>
									<div class="splide__track mrn-tabbed-layout__panel-track">
										<ul class="splide__list mrn-tabbed-layout__panel-list">
								<?php endif; ?>

								<?php foreach ( $rendered_tabs as $tab_index => $tab_item ) : ?>
									<?php if ( $uses_slider ) : ?>
										<li
											class="mrn-tabbed-layout__panel splide__slide<?php echo 0 === $tab_index ? ' is-active' : ''; ?>"
											data-mrn-tab-panel
										>
											<div
												id="<?php echo esc_attr( $tab_item['panel_id'] ); ?>"
												class="mrn-tabbed-layout__panel-body"
												role="tabpanel"
												aria-labelledby="<?php echo esc_attr( $tab_item['button_id'] ); ?>"
												aria-hidden="<?php echo 0 === $tab_index ? 'false' : 'true'; ?>"
												data-mrn-tab-panel-content
												>
													<?php echo $tab_item['markup']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Nested builder rows escape their own output. ?>
												</div>
										</li>
									<?php else : ?>
										<?php if ( $mobile_accordion ) : ?>
										<details class="mrn-tabbed-layout__drawer" data-mrn-tab-drawer<?php echo 0 === $tab_index ? ' open' : ''; ?>>
											<summary id="<?php echo esc_attr( $tab_item['drawer_id'] ); ?>" class="mrn-tabbed-layout__summary" aria-controls="<?php echo esc_attr( $tab_item['panel_id'] ); ?>">
												<?php echo $tab_item['icon_markup']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Escaped shared icon markup. ?>
												<span<?php echo '' === $tab_item['label'] ? ' class="screen-reader-text"' : ''; ?>><?php echo esc_html( $tab_item['accessible_label'] ); ?></span>
											</summary>
										<?php endif; ?>
										<div
											id="<?php echo esc_attr( $tab_item['panel_id'] ); ?>"
											class="mrn-tabbed-layout__panel<?php echo 0 === $tab_index ? ' is-active' : ''; ?>"
											role="<?php echo $mobile_accordion ? 'region' : 'tabpanel'; ?>"
											aria-labelledby="<?php echo esc_attr( $mobile_accordion ? $tab_item['drawer_id'] : $tab_item['button_id'] ); ?>"
											data-mrn-tab-panel
										>
											<?php if ( $mobile_cards ) : ?>
												<?php // The hidden tab strip's icon and label head each card; the card is already named by its tab. ?>
												<div class="mrn-tabbed-layout__card-head" aria-hidden="true">
													<?php echo $tab_item['icon_markup']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Escaped shared icon markup. ?>
													<?php if ( '' !== $tab_item['label'] ) : ?>
														<span class="mrn-tabbed-layout__card-label"><?php echo esc_html( $tab_item['accessible_label'] ); ?></span>
													<?php endif; ?>
												</div>
											<?php endif; ?>
											<?php echo $tab_item['markup']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Nested builder rows escape their own output. ?>
										</div>
										<?php if ( $mobile_accordion ) : ?></details><?php endif; ?>
									<?php endif; ?>
								<?php endforeach; ?>

								<?php if ( $uses_slider ) : ?>
										</ul>
									</div>
								<?php endif; ?>
							</div>
						</div>
				</div>
			</div>
		</div>
	</div>
</section>
