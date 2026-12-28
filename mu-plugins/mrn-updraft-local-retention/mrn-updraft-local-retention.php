<?php
/**
 * Plugin Name: MRN Updraft Backup Policy
 * Description: Enforces the MRN Updraft backup policy, limits local backup sets, and repairs missing scheduled events.
 * Author: MRN Web Designs
 * Version: 0.8.18
 */

defined('ABSPATH') || exit;

const MRN_UPDRAFT_LOCAL_RETENTION_VERSION = '0.8.18';

require_once __DIR__ . '/includes/class-mrn-updraft-mainwp-policy.php';
MRN_Updraft_MainWP_Policy::init();

require_once __DIR__ . '/includes/maintenance-bootstrap.php';

/**
 * Cron hook used for scheduled local backup cleanup.
 */
const MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK = 'mrn_updraft_local_retention_cleanup';

MRN_Updraft_Manual_Only::init();

/**
 * Default number of local backup sets to retain.
 */
const MRN_UPDRAFT_LOCAL_RETENTION_MAX_SETS = 4;

/**
 * Numerical guardrails used alongside UpdraftPlus Premium retention rules.
 *
 * Twenty-three file sets cover seven daily, four weekly, and twelve 30-day
 * recovery points. Database history gets a larger ceiling because labeled
 * pre-deploy database-only backups share the same Updraft history.
 */
const MRN_UPDRAFT_REMOTE_FILE_RETENTION_MAX_SETS = 23;
const MRN_UPDRAFT_REMOTE_DATABASE_RETENTION_MAX_SETS = 100;

/** Option marking sites excluded from the MRN routine backup policy. */
const MRN_UPDRAFT_BACKUP_POLICY_EXCLUDED_OPTION = 'mrn_updraft_backup_policy_excluded';

/**
 * Maximum age for routine backups under the twelve-period monthly policy.
 */
const MRN_UPDRAFT_ROUTINE_RETENTION_MAX_DAYS = 395;

/**
 * Resolve the canonical site hostname used for deterministic scheduling and
 * remote-prefix validation.
 */
function mrn_updraft_backup_policy_get_hostname(): string {
	$hostname = defined('MRN_UPDRAFT_BACKUP_HOSTNAME')
		? MRN_UPDRAFT_BACKUP_HOSTNAME
		: wp_parse_url(home_url('/'), PHP_URL_HOST);
	$hostname = is_string($hostname) ? strtolower(rtrim($hostname, '.')) : '';

	return filter_var($hostname, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME) ? $hostname : '';
}

/**
 * Resolve the full sanitized hostname for the policy's isolated S3 prefix.
 * An explicitly configured backup hostname preserves identity during cutover.
 */
function mrn_updraft_backup_policy_get_sanitized_hostname(): string {
	$hostname = mrn_updraft_backup_policy_get_hostname();
	if ('' === $hostname) {
		return '';
	}

	$sanitized = preg_replace('/[^a-z0-9]+/', '-', $hostname);

	return is_string($sanitized) ? trim($sanitized, '-') : '';
}

/**
 * Determine whether the current site is a development/review environment
 * (for example `*.mrndev.io`) rather than staging or production.
 *
 * Reuses mrn-environment-runtime's conservative host classification instead
 * of duplicating suffix-matching logic. Defaults to false (production-like)
 * when that component is unavailable, matching its own conservative default.
 */
function mrn_updraft_backup_policy_is_dev_environment(): bool {
	$environment = function_exists('wp_get_environment_type') ? wp_get_environment_type() : '';
	if (in_array($environment, array('local', 'development'), true)) {
		return true;
	}
	if ('staging' === $environment) {
		return false;
	}

	if (!function_exists('mrn_environment_runtime_host_signal')) {
		return false;
	}

	return 'non_production' === mrn_environment_runtime_host_signal();
}

/**
 * Calculate a stable daily backup time between 01:00 and 04:59.
 */
function mrn_updraft_backup_policy_get_start_time(): string {
	$hostname = mrn_updraft_backup_policy_get_hostname();
	if ('' === $hostname) {
		return '03:00';
	}

	$minute_index = (int) ((int) sprintf('%u', crc32($hostname)) % 240);
	$hour = 1 + intdiv($minute_index, 60);
	$minute = $minute_index % 60;

	return sprintf('%02d:%02d', $hour, $minute);
}

/**
 * Read an Updraft option through its own options layer when available.
 *
 * @param string $name    Option name.
 * @param mixed  $default Default value.
 * @return mixed
 */
function mrn_updraft_backup_policy_get_option(string $name, $default = false) {
	if (class_exists('UpdraftPlus_Options') && method_exists('UpdraftPlus_Options', 'get_updraft_option')) {
		return UpdraftPlus_Options::get_updraft_option($name, $default);
	}

	return get_option($name, $default);
}

/**
 * Update an Updraft option through its own options layer when available.
 *
 * @param string $name  Option name.
 * @param mixed  $value New value.
 */
function mrn_updraft_backup_policy_update_option(string $name, $value): void {
	if (class_exists('UpdraftPlus_Options') && method_exists('UpdraftPlus_Options', 'update_updraft_option')) {
		UpdraftPlus_Options::update_updraft_option($name, $value);
		return;
	}

	update_option($name, $value);
}

/**
 * Return the UpdraftPlus Premium advanced-retention rules for both backup
 * types: seven daily points, then four weekly points, then twelve 30-day
 * points. The final age boundary is enforced separately below.
 *
 * @return array{db:array<int,array<string,string>>,files:array<int,array<string,string>>}
 */
function mrn_updraft_backup_policy_get_retention_rules(): array {
	$rules = array(
		array(
			'after-howmany' => '7',
			'after-period'  => '86400',
			'every-howmany' => '1',
			'every-period'  => '604800',
		),
		array(
			'after-howmany' => '35',
			'after-period'  => '86400',
			'every-howmany' => '30',
			'every-period'  => '86400',
		),
	);

	return array(
		'db'    => $rules,
		'files' => $rules,
	);
}

/**
 * Compare scalar and structured Updraft settings without flattening arrays.
 *
 * @param mixed $current Current option value.
 * @param mixed $desired Desired policy value.
 */
function mrn_updraft_backup_policy_setting_matches($current, $desired): bool {
	if (is_array($desired)) {
		return is_array($current) && $current === $desired;
	}

	return (string) $current === (string) $desired;
}

/** Determine whether MainWP has explicitly excluded this site from the policy. */
function mrn_updraft_backup_policy_is_excluded(): bool {
	return MRN_Updraft_Manual_Only::suspends_policy() || '1' === (string) get_option(MRN_UPDRAFT_BACKUP_POLICY_EXCLUDED_OPTION, '0');
}

/**
 * Determine whether an UpdraftPlus version is a Premium distribution.
 *
 * UpdraftPlus reserves the leading major version `2` (with an additional
 * version component) for its paid distribution. This is deliberately kept
 * separate from the runtime hook check below so it can be regression tested
 * without a loaded UpdraftPlus installation.
 */
function mrn_updraft_backup_policy_is_premium_version(string $version): bool {
	return 1 === preg_match('/^2\\.\\d+\\.\\d+\\.\\d+$/', $version);
}

/**
 * Determine whether UpdraftPlus Premium's advanced-retention engine is active.
 *
 * Premium registers its pruning-group hook lazily in some request contexts.
 * The distribution version is therefore the capability signal, while the hook
 * remains the preferred runtime signal when it has been registered.
 */
function mrn_updraft_backup_policy_has_advanced_retention(): bool {
	if (false !== has_filter('updraftplus_group_backups_for_pruning')) {
		return true;
	}

	if (!defined('UPDRAFTPLUS_DIR') || !function_exists('get_file_data')) {
		return false;
	}

	$headers = get_file_data(
		trailingslashit(UPDRAFTPLUS_DIR) . 'updraftplus.php',
		array('version' => 'Version'),
		'plugin'
	);
	$version = isset($headers['version']) && is_string($headers['version']) ? $headers['version'] : '';

	return mrn_updraft_backup_policy_is_premium_version($version);
}

/**
 * Check whether the current user can view MRN admin notifications.
 *
 * @return bool
 */
function mrn_updraft_backup_policy_can_view_notifications(): bool {
	if (function_exists('mrn_dashboard_support_notifications_capability')) {
		return current_user_can(mrn_dashboard_support_notifications_capability());
	}

	return current_user_can('manage_options');
}

/**
 * Enforce the non-secret MRN backup policy on every stack runtime.
 *
 * Remote storage credentials and destinations are deliberately excluded. They
 * must be provisioned separately and are validated below without being changed.
 *
 * Development/review environments skip the routine scheduled backup (interval
 * enforced as `manual` instead of `daily`); the deploy-time backup gate is
 * separate, always on-demand via `wp updraftplus backup`, and unaffected by
 * this schedule setting on any environment.
 */
function mrn_updraft_backup_policy_get_desired_settings(): array {
	$start_time = mrn_updraft_backup_policy_get_start_time();
	$schedule_interval = mrn_updraft_backup_policy_is_dev_environment() ? 'manual' : 'daily';
	return array(
		'updraft_interval'          => $schedule_interval,
		'updraft_interval_database' => $schedule_interval,
		'updraft_retain'            => (string) MRN_UPDRAFT_REMOTE_FILE_RETENTION_MAX_SETS,
		'updraft_retain_db'         => (string) MRN_UPDRAFT_REMOTE_DATABASE_RETENTION_MAX_SETS,
		'updraft_retain_extrarules' => mrn_updraft_backup_policy_get_retention_rules(),
		'updraft_delete_local'      => '1',
		'updraft_include_wpcore'    => '0',
		'updraft_include_plugins'   => '1',
		'updraft_include_themes'    => '1',
		'updraft_include_uploads'   => '1',
		'updraft_include_others'    => '1',
		'updraft_include_mu-plugins' => '1',
		'updraft_starttime_files'   => $start_time,
		'updraft_starttime_db'      => $start_time,
	);
}

/** Enforce the fixed, non-secret policy; leave storage credentials untouched. */
function mrn_updraft_backup_policy_enforce_settings(): void {
	if (mrn_updraft_backup_policy_is_excluded()) {
		return;
	}

	$desired = mrn_updraft_backup_policy_get_desired_settings();
	$schedule_changed = false;

	foreach ($desired as $name => $value) {
		if (mrn_updraft_backup_policy_setting_matches(mrn_updraft_backup_policy_get_option($name, ''), $value)) {
			continue;
		}

		mrn_updraft_backup_policy_update_option($name, $value);
		if (in_array($name, array('updraft_interval', 'updraft_interval_database', 'updraft_starttime_files', 'updraft_starttime_db'), true)) {
			$schedule_changed = true;
		}
	}

	if ($schedule_changed) {
		wp_clear_scheduled_hook('updraft_backup');
		wp_clear_scheduled_hook('updraft_backup_database');
	}
}
add_action('init', 'mrn_updraft_backup_policy_enforce_settings', 15);

/**
 * Prune routine recovery points after the twelve 30-day periods end.
 * UpdraftPlus excludes imported and Always Keep backups before this filter.
 *
 * @param bool  $prune_it        Existing Updraft pruning decision.
 * @param mixed $type            Backup type (unused; required by filter).
 * @param mixed $backup_datestamp Backup timestamp.
 * @param mixed $entity          Backup entity (unused; required by filter).
 * @param mixed $entity_how_many Entity count (unused; required by filter).
 * @param mixed $rule            Active advanced rule (unused; required by filter).
 * @param mixed $group_id        Advanced-rule group (unused; required by filter).
 */
function mrn_updraft_backup_policy_prune_expired_routine_backup($prune_it, $type, $backup_datestamp, $entity, $entity_how_many, $rule, $group_id): bool {
	unset($type, $entity, $entity_how_many, $rule, $group_id);
	if (mrn_updraft_backup_policy_is_excluded()) {
		return (bool) $prune_it;
	}

	if (!is_numeric($backup_datestamp)) {
		return (bool) $prune_it;
	}

	$cutoff = time() - (MRN_UPDRAFT_ROUTINE_RETENTION_MAX_DAYS * 86400);

	return (int) $backup_datestamp < $cutoff ? true : (bool) $prune_it;
}
add_filter('updraftplus_prune_or_not', 'mrn_updraft_backup_policy_prune_expired_routine_backup', 999, 7);

/**
 * Inspect S3 configuration without returning or changing credential values.
 *
 * @return array{configured:bool,isolated:bool,expected_suffix:string}
 */
function mrn_updraft_backup_policy_get_remote_status(): array {
	$hostname = mrn_updraft_backup_policy_get_sanitized_hostname();
	$expected_suffix = '' !== $hostname ? 'sites/' . $hostname : '';
	$services = array_values((array) mrn_updraft_backup_policy_get_option('updraft_service', array()));
	$status = array(
		'configured'      => in_array('s3', $services, true),
		'isolated'        => false,
		'expected_suffix' => $expected_suffix,
	);

	if (!$status['configured'] || '' === $expected_suffix) {
		return $status;
	}

	$s3 = mrn_updraft_backup_policy_get_option('updraft_s3', array());
	$settings_list = is_array($s3) && isset($s3['settings']) && is_array($s3['settings'])
		? $s3['settings']
		: array($s3);

	$active_count = 0;
	$all_isolated = true;
	foreach ($settings_list as $settings) {
		if (!is_array($settings) || (isset($settings['instance_enabled']) && '1' !== (string) $settings['instance_enabled'])) {
			continue;
		}
		++$active_count;
		$path = isset($settings['path']) && is_string($settings['path']) ? trim($settings['path'], '/') : '';
		$suffix_with_separator = '/' . $expected_suffix;
		if (substr($path, -strlen($suffix_with_separator)) !== $suffix_with_separator) {
			$all_isolated = false;
		}
	}
	$status['configured'] = $active_count > 0;
	$status['isolated'] = $active_count > 0 && $all_isolated;

	return $status;
}

/**
 * Build a secret-free, machine-readable backup-policy report for MainWP.
 *
 * @return array<string,mixed>
 */
function mrn_updraft_backup_policy_get_retention_status(): array {
	if (MRN_Updraft_Manual_Only::suspends_policy()) {
		return array(
			'policy_version'  => '2026.12',
			'plugin_version'  => MRN_UPDRAFT_LOCAL_RETENTION_VERSION,
			'management_mode' => MRN_Updraft_Manual_Only::active() ? 'manual_only' : 'manual_only_transition',
			'excluded'        => false,
			'compliant'       => false,
			'checks'          => array(),
		);
	}
	if (mrn_updraft_backup_policy_is_excluded()) {
		return array(
			'policy_version'   => '2026.09',
			'plugin_version'   => MRN_UPDRAFT_LOCAL_RETENTION_VERSION,
			'management_mode'  => 'excluded',
			'excluded'         => true,
			'exclusion_reason' => 'p_and_p_not_yes',
			'compliant'        => false,
			'checks'            => array(),
		);
	}

	$expected_schedule = mrn_updraft_backup_policy_is_dev_environment() ? 'manual' : 'daily';
	$expected_rules = mrn_updraft_backup_policy_get_retention_rules();
	$current_rules = mrn_updraft_backup_policy_get_option('updraft_retain_extrarules', array());
	$remote = mrn_updraft_backup_policy_get_remote_status();
	$start_time = mrn_updraft_backup_policy_get_start_time();
	$checks = array(
		'schedule_files'            => $expected_schedule === (string) mrn_updraft_backup_policy_get_option('updraft_interval', ''),
		'schedule_database'         => $expected_schedule === (string) mrn_updraft_backup_policy_get_option('updraft_interval_database', ''),
		'file_retention_cap'        => (string) MRN_UPDRAFT_REMOTE_FILE_RETENTION_MAX_SETS === (string) mrn_updraft_backup_policy_get_option('updraft_retain', ''),
		'database_retention_cap'    => (string) MRN_UPDRAFT_REMOTE_DATABASE_RETENTION_MAX_SETS === (string) mrn_updraft_backup_policy_get_option('updraft_retain_db', ''),
		'advanced_rules_configured' => mrn_updraft_backup_policy_setting_matches($current_rules, $expected_rules),
		'advanced_rules_active'     => mrn_updraft_backup_policy_has_advanced_retention(),
		'delete_local'              => '1' === (string) mrn_updraft_backup_policy_get_option('updraft_delete_local', ''),
		'wordpress_core_excluded'   => '0' === (string) mrn_updraft_backup_policy_get_option('updraft_include_wpcore', ''),
		'plugins_included'          => '1' === (string) mrn_updraft_backup_policy_get_option('updraft_include_plugins', ''),
		'themes_included'           => '1' === (string) mrn_updraft_backup_policy_get_option('updraft_include_themes', ''),
		'uploads_included'          => '1' === (string) mrn_updraft_backup_policy_get_option('updraft_include_uploads', ''),
		'other_content_included'    => '1' === (string) mrn_updraft_backup_policy_get_option('updraft_include_others', ''),
		'mu_plugins_included'       => '1' === (string) mrn_updraft_backup_policy_get_option('updraft_include_mu-plugins', ''),
		'files_start_time'          => $start_time === (string) mrn_updraft_backup_policy_get_option('updraft_starttime_files', ''),
		'database_start_time'       => $start_time === (string) mrn_updraft_backup_policy_get_option('updraft_starttime_db', ''),
		'remote_configured'         => $remote['configured'],
		'remote_isolated'           => $remote['isolated'],
	);

	return array(
		'policy_version'        => '2026.09',
		'plugin_version'        => MRN_UPDRAFT_LOCAL_RETENTION_VERSION,
		'expected_schedule'     => $expected_schedule,
		'file_retention_cap'    => MRN_UPDRAFT_REMOTE_FILE_RETENTION_MAX_SETS,
		'database_retention_cap' => MRN_UPDRAFT_REMOTE_DATABASE_RETENTION_MAX_SETS,
		'retention_profile'     => array(
			'daily'           => 7,
			'weekly'          => 4,
			'thirty_day'      => 12,
			'max_routine_days' => MRN_UPDRAFT_ROUTINE_RETENTION_MAX_DAYS,
		),
		'expected_rules'       => $expected_rules,
		'checks'               => $checks,
		'compliant'            => !in_array(false, $checks, true),
	);
}

/**
 * Add backup-policy evidence to the existing Stack runtime report.
 *
 * @param mixed $report Existing runtime report.
 * @return array<string,mixed>
 */
function mrn_updraft_backup_policy_add_runtime_report($report): array {
	if (!is_array($report)) {
		$report = array();
	}

	$report['backup_policy'] = mrn_updraft_backup_policy_get_retention_status();

	return $report;
}
add_filter('mrn_loader_runtime_report', 'mrn_updraft_backup_policy_add_runtime_report', 20);

/**
 * Warn administrators when remote backups are missing or share a bucket root.
 */
function mrn_updraft_backup_policy_remote_notice(): void {
	if (mrn_updraft_backup_policy_is_excluded() || !mrn_updraft_backup_policy_can_view_notifications()) {
		return;
	}

	$status = mrn_updraft_backup_policy_get_remote_status();
	if ($status['configured'] && $status['isolated']) {
		return;
	}

	$message = !$status['configured']
		? __('MRN backup policy: Amazon S3 remote storage is not configured.', 'mrn-updraft-local-retention')
		: sprintf(
			/* translators: %s is the required non-secret S3 path suffix. */
			__('MRN backup policy: the S3 destination must use a unique path ending in %s. Remote retention is unsafe while sites share a bucket root.', 'mrn-updraft-local-retention'),
			$status['expected_suffix']
		);

	printf(
		'<div class="notice notice-error"><p>%s</p></div>',
		esc_html($message)
	);
}

/**
 * Warn when the Premium advanced-retention engine is unavailable.
 */
function mrn_updraft_backup_policy_advanced_retention_notice(): void {
	if (mrn_updraft_backup_policy_is_excluded() || !mrn_updraft_backup_policy_can_view_notifications() || mrn_updraft_backup_policy_has_advanced_retention()) {
		return;
	}

	printf(
		'<div class="notice notice-error"><p>%s</p></div>',
		esc_html__('MRN backup policy: UpdraftPlus advanced retention is unavailable. The seven-daily, four-weekly, twelve-30-day policy cannot be guaranteed.', 'mrn-updraft-local-retention')
	);
}

/**
 * Collect the Updraft remote-storage notification for the Notifications Center.
 *
 * @param array<int, array<string, mixed>> $notifications Existing notifications.
 * @return array<int, array<string, mixed>>
 */
function mrn_updraft_backup_policy_dashboard_notifications($notifications): array {
	if (mrn_updraft_backup_policy_is_excluded() || !mrn_updraft_backup_policy_can_view_notifications()) {
		return is_array($notifications) ? $notifications : array();
	}

	if (!is_array($notifications)) {
		$notifications = array();
	}

	$status = mrn_updraft_backup_policy_get_remote_status();
	if (!$status['configured'] || !$status['isolated']) {
		$message = !$status['configured']
			? 'MRN backup policy: Amazon S3 remote storage is not configured.'
			: sprintf(
				'MRN backup policy: the S3 destination must use a unique path ending in %s. Remote retention is unsafe while sites share a bucket root.',
				$status['expected_suffix']
			);

		$notifications[] = array(
			'id'       => 'mrn-updraft-backup-policy-remote-storage',
			'group'    => 'stack',
			'type'     => 'error',
			'title'    => 'MRN backup policy needs attention.',
			'message'  => $message,
			'source'   => 'MRN Updraft Backup Policy',
			'priority' => 15,
		);
	}

	if (!mrn_updraft_backup_policy_has_advanced_retention()) {
		$notifications[] = array(
			'id'       => 'mrn-updraft-backup-policy-advanced-retention',
			'group'    => 'stack',
			'type'     => 'error',
			'title'    => 'MRN backup policy needs attention.',
			'message'  => 'UpdraftPlus advanced retention is unavailable. The seven-daily, four-weekly, twelve-30-day policy cannot be guaranteed.',
			'source'   => 'MRN Updraft Backup Policy',
			'priority' => 15,
		);
	}

	return $notifications;
}

/**
 * Register dashboard notifications after all MU plugins have loaded.
 */
function mrn_updraft_backup_policy_register_dashboard_notifications(): void {
	if (function_exists('mrn_dashboard_support_collect_notifications')) {
		add_filter('mrn_dashboard_support_notifications', 'mrn_updraft_backup_policy_dashboard_notifications');
		return;
	}

	add_action('admin_notices', 'mrn_updraft_backup_policy_remote_notice');
	add_action('admin_notices', 'mrn_updraft_backup_policy_advanced_retention_notice');
}

add_action('plugins_loaded', 'mrn_updraft_backup_policy_register_dashboard_notifications', 20);

/**
 * Resolve the next occurrence of a configured Updraft HH:MM start time.
 *
 * @param int|false $default_timestamp Updraft's proposed first run.
 * @param string    $option_name       Start-time option name.
 * @return int|false
 */
function mrn_updraft_local_retention_get_next_start_time($default_timestamp, string $option_name) {
	if (mrn_updraft_backup_policy_is_excluded()) {
		return $default_timestamp;
	}

	$start_time = get_option($option_name, '');
	if (!is_string($start_time) || 1 !== preg_match('/^(\d{2}):(\d{2})$/', $start_time, $matches)) {
		return $default_timestamp;
	}

	$hour   = (int) $matches[1];
	$minute = (int) $matches[2];
	if ($hour > 23 || $minute > 59) {
		return $default_timestamp;
	}

	$now      = new DateTimeImmutable('now', wp_timezone());
	$next_run = $now->setTime($hour, $minute);
	if ($next_run <= $now) {
		$next_run = $next_run->modify('+1 day');
	}

	return $next_run->getTimestamp();
}

/**
 * Enforce the configured file backup start time after all Updraft filters.
 *
 * @param int|false $default_timestamp Updraft's proposed first run.
 * @return int|false
 */
function mrn_updraft_local_retention_filter_files_start_time($default_timestamp) {
	return mrn_updraft_local_retention_get_next_start_time($default_timestamp, 'updraft_starttime_files');
}
add_filter('updraftplus_schedule_firsttime_files', 'mrn_updraft_local_retention_filter_files_start_time', 999);

/**
 * Enforce the configured database backup start time after all Updraft filters.
 *
 * @param int|false $default_timestamp Updraft's proposed first run.
 * @return int|false
 */
function mrn_updraft_local_retention_filter_database_start_time($default_timestamp) {
	return mrn_updraft_local_retention_get_next_start_time($default_timestamp, 'updraft_starttime_db');
}
add_filter('updraftplus_schedule_firsttime_db', 'mrn_updraft_local_retention_filter_database_start_time', 999);

/**
 * Ensure the recurring cleanup event exists.
 */
function mrn_updraft_local_retention_schedule_cleanup(): void {
	if (mrn_updraft_backup_policy_is_excluded()) {
		return;
	}

	$event = function_exists('wp_get_scheduled_event')
		? wp_get_scheduled_event(MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK)
		: false;

	if ($event && isset($event->schedule) && 'daily' === $event->schedule) {
		$event_hour = (int) wp_date('G', (int) $event->timestamp, wp_timezone());
		$event_minute = (int) wp_date('i', (int) $event->timestamp, wp_timezone());

		if (3 === $event_hour && 0 === $event_minute) {
			return;
		}
	}

	if ($event) {
		wp_clear_scheduled_hook(MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK);
	}

	$timezone = wp_timezone();
	$now = new DateTimeImmutable('now', $timezone);
	$next_run = $now->setTime(3, 0);

	if ($next_run <= $now) {
		$next_run = $next_run->modify('+1 day');
	}

	wp_schedule_event($next_run->getTimestamp(), 'daily', MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK);
}
add_action('init', 'mrn_updraft_local_retention_schedule_cleanup');

/**
 * Restore Updraft's file and database cron events when a database restore leaves
 * the saved schedule settings in place but omits the corresponding WP-Cron rows.
 */
function mrn_updraft_local_retention_repair_backup_schedules(): void {
	global $updraftplus;
	if (mrn_updraft_backup_policy_is_excluded()) {
		return;
	}

	if (!is_object($updraftplus)) {
		return;
	}

	$schedules = array(
		array(
			'hook'     => 'updraft_backup',
			'option'   => 'updraft_interval',
			'scheduler' => 'schedule_backup',
		),
		array(
			'hook'     => 'updraft_backup_database',
			'option'   => 'updraft_interval_database',
			'scheduler' => 'schedule_backup_database',
		),
	);

	foreach ($schedules as $schedule) {
		$interval = get_option($schedule['option'], 'manual');
		$interval = is_string($interval) ? sanitize_key($interval) : 'manual';

		if ('manual' === $interval || '' === $interval) {
			continue;
		}

		if (false !== wp_next_scheduled($schedule['hook'])) {
			continue;
		}

		if (!method_exists($updraftplus, $schedule['scheduler'])) {
			continue;
		}

		$updraftplus->{$schedule['scheduler']}($interval);
	}
}
add_action('init', 'mrn_updraft_local_retention_repair_backup_schedules', 20);

/**
 * Determine the local Updraft storage directory.
 */
function mrn_updraft_local_retention_get_directory(): string {
	$directory = defined('UPDRAFT_DIR') && is_string(UPDRAFT_DIR) && '' !== UPDRAFT_DIR
		? UPDRAFT_DIR
		: WP_CONTENT_DIR . '/updraft';

	$directory = apply_filters('mrn_updraft_local_retention_directory', $directory);

	if (!is_string($directory) || '' === $directory) {
		return '';
	}

	return untrailingslashit($directory) . '/';
}

/**
 * Resolve the retention limit.
 */
function mrn_updraft_local_retention_get_max_sets(): int {
	$max_sets = (int) apply_filters('mrn_updraft_local_retention_max_sets', MRN_UPDRAFT_LOCAL_RETENTION_MAX_SETS);

	return max(0, $max_sets);
}

/**
 * Convert a local Updraft backup filename to a backup-set key.
 */
function mrn_updraft_local_retention_get_set_key(string $filename): string {
	$name = strtolower($filename);
	if (0 !== strpos($name, 'backup_')) {
		return '';
	}

	$basename = preg_replace('/\.(?:zip|gz|bz2|crypt|tar)(?:\.\d+)?$/i', '', $filename);
	if (!is_string($basename) || '' === $basename) {
		return '';
	}

	$dash_pos = strrpos($basename, '-');
	if (false === $dash_pos || 0 === $dash_pos) {
		return '';
	}

	return substr($basename, 0, $dash_pos);
}

/**
 * Clean local Updraft backups down to the configured number of sets.
 */
function mrn_updraft_local_retention_cleanup_local_backups(): void {
	if (mrn_updraft_backup_policy_is_excluded()) {
		return;
	}

	$directory = mrn_updraft_local_retention_get_directory();
	if ('' === $directory || !is_dir($directory)) {
		return;
	}

	$max_sets = mrn_updraft_local_retention_get_max_sets();
	$candidates = glob($directory . 'backup_*');
	if (!is_array($candidates) || empty($candidates)) {
		return;
	}

	$sets = array();

	foreach ($candidates as $candidate) {
		if (!is_string($candidate) || !is_file($candidate)) {
			continue;
		}

		$key = mrn_updraft_local_retention_get_set_key((string) basename($candidate));
		if ('' === $key) {
			continue;
		}

		if (!isset($sets[$key])) {
			$sets[$key] = array(
				'mtime' => filemtime($candidate) ?: 0,
				'files' => array(),
			);
		}

		$mtime = filemtime($candidate) ?: 0;
		if ($mtime > $sets[$key]['mtime']) {
			$sets[$key]['mtime'] = $mtime;
		}

		$sets[$key]['files'][] = $candidate;
	}

	if (count($sets) <= $max_sets) {
		return;
	}

	uasort(
		$sets,
		static function (array $a, array $b): int {
			return $b['mtime'] <=> $a['mtime'];
		}
	);

	$set_keys = array_keys($sets);
	$keys_to_delete = array_slice($set_keys, $max_sets);

	foreach ($keys_to_delete as $key_to_delete) {
		if (!isset($sets[$key_to_delete]['files']) || !is_array($sets[$key_to_delete]['files'])) {
			continue;
		}

		foreach ($sets[$key_to_delete]['files'] as $file_to_delete) {
			if (is_string($file_to_delete) && is_file($file_to_delete)) {
				wp_delete_file($file_to_delete);
			}
		}
	}
}

add_action(MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK, 'mrn_updraft_local_retention_cleanup_local_backups');
add_action('updraftplus_backup_complete', 'mrn_updraft_local_retention_cleanup_local_backups');
add_action('updraft_backup_complete', 'mrn_updraft_local_retention_cleanup_local_backups');
