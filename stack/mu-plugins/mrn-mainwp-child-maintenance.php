<?php
/**
 * Plugin Name: MRN MainWP Child Maintenance Loader
 * Description: Loads guarded Child maintenance independently of the Updraft backup policy.
 * Version: 0.1.0
 *
 * @package MRN_MainWP_Child_Maintenance
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'muplugins_loaded',
	static function () {
		if ( is_readable( __DIR__ . '/mrn-mainwp-child-maintenance/mrn-mainwp-child-maintenance.php' ) ) {
			// nosemgrep: semgrep.php-dynamic-include -- Fixed component entry point.
			require_once __DIR__ . '/mrn-mainwp-child-maintenance/mrn-mainwp-child-maintenance.php';
		}
	}
);
