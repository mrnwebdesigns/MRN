<?php
/**
 * Load the separate Child maintenance component alongside the backup policy.
 *
 * @package MRN_Updraft_Backup_Policy
 */

defined( 'ABSPATH' ) || exit;

$mrn_maintenance_entry = dirname( __DIR__, 2 ) . '/mrn-mainwp-child-maintenance/mrn-mainwp-child-maintenance.php';
if ( is_readable( $mrn_maintenance_entry ) ) {
	// nosemgrep: semgrep.php-dynamic-include -- Fixed sibling component entry point.
	require_once $mrn_maintenance_entry;
}
unset( $mrn_maintenance_entry );
