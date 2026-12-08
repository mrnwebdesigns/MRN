<?php
/**
 * Plugin Name: MRN Admin Editor Team Review
 * Description: Enables the approved admin pilot on this development site only.
 */
defined( 'ABSPATH' ) || exit;
if ( 'development' === wp_get_environment_type()
    && 'mrnwebdesigns.mrndev.io' === wp_parse_url( home_url(), PHP_URL_HOST )
    && ! defined( 'MRN_EDITOR_EXPERIENCE_ENABLED' ) ) {
    define( 'MRN_EDITOR_EXPERIENCE_ENABLED', true );
}
