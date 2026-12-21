<?php
/**
 * Plugin Name: MRN MainWP Child Maintenance
 * Description: Guarded MainWP updates, backup labels and isolated form testing.
 * Author: MRN Web Designs
 * Version: 0.1.0
 *
 * @package MRN_MainWP_Child_Maintenance
 */

defined( 'ABSPATH' ) || exit;

// An older, still-installed backup-policy MU may have registered these hooks
// during WordPress's MU loading phase. Preserve that runtime until it upgrades.
if ( ! class_exists( 'MRN_Updraft_MainWP_Maintenance', false ) ) {
	require_once __DIR__ . '/includes/class-mrn-updraft-mainwp-maintenance.php';
	MRN_Updraft_MainWP_Maintenance::init();
}

if ( ! class_exists( 'MRN_Form_Test', false ) ) {
	require_once __DIR__ . '/includes/class-mrn-form-test.php';
	MRN_Form_Test::init();
}
