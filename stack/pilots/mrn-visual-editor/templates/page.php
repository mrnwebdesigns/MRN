<?php
/**
 * Render only block content on explicitly marked pages.
 *
 * @package MRNVisualEditor
 */

defined( 'ABSPATH' ) || exit;

$mrn_chrome_main = function_exists( 'mrnwebdesigns_chrome_wraps_main' ) && mrnwebdesigns_chrome_wraps_main();
get_header();
if ( ! $mrn_chrome_main ) {
	echo '<main id="primary" class="site-main">';
}
while ( have_posts() ) {
	the_post();
	echo '<div class="mrn-content-builder mrn-visual-content">';
	if ( ! has_block( 'acf/mrn-hero' ) ) {
		the_title( '<h1 class="screen-reader-text">', '</h1>' );
	}
	the_content();
	echo '</div>';
}
if ( ! $mrn_chrome_main ) {
	echo '</main>';
}
get_footer();
