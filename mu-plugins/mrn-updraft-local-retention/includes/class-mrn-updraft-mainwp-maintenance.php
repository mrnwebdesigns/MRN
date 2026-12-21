<?php
/**
 * Compatibility include for MainWP Child maintenance during Stack upgrades.
 *
 * @package MRN_Updraft_Backup_Policy
 */

defined( 'ABSPATH' ) || exit;

// nosemgrep: semgrep.php-dynamic-include -- Fixed sibling component and filename.
require_once dirname( __DIR__, 2 ) . '/mrn-mainwp-child-maintenance/includes/class-mrn-updraft-mainwp-maintenance.php';
