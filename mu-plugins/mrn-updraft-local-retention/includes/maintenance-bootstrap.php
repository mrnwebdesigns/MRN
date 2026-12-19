<?php
/**
 * Load guarded maintenance and form testing independently of retention hooks.
 *
 * @package MRN_Updraft_Backup_Policy
 */

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/class-mrn-updraft-mainwp-maintenance.php';
MRN_Updraft_MainWP_Maintenance::init();

// Off by default; changes nothing for ordinary visitor submissions.
require_once __DIR__ . '/class-mrn-form-test.php';
MRN_Form_Test::init();
