<?php
/**
 * Plugin Name: MRN Admin Editor Production Pilot
 * Description: Enables the approved admin pilot on the named production site.
 */

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'MRN_EDITOR_EXPERIENCE_ENABLED' )
	&& 'production' === wp_get_environment_type()
	&& 'mrnwebdesigns.com' === wp_parse_url( home_url(), PHP_URL_HOST ) ) {
	define( 'MRN_EDITOR_EXPERIENCE_ENABLED', true );
}
