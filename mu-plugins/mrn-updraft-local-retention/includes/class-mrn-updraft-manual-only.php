<?php
/**
 * Exact per-site transition to local, operator-initiated Updraft recovery.
 *
 * @package MRN_Updraft_Backup_Policy
 */

defined( 'ABSPATH' ) || exit;

final class MRN_Updraft_Manual_Only {

	const STATE = 'mrn_updraft_manual_only_state';
	const TTL   = 600;
	const OPS   = array( 'preview_manual_only', 'enable_manual_only', 'preview_manual_only_rollback', 'rollback_manual_only' );
	const WRITE = array( 'enable_manual_only', 'rollback_manual_only' );

	/** Suppress the option guards only inside the authenticated rollback write. */
	private static $restoring = false;

	public static function init() {
		if ( self::active() && ! defined( 'UPDRAFTPLUS_NOAUTOBACKUPS' ) ) {
			define( 'UPDRAFTPLUS_NOAUTOBACKUPS', true );
		}
		add_filter( 'pre_schedule_event', array( __CLASS__, 'schedule' ), 10, 2 );
		foreach ( self::manual_settings() as $key => $value ) {
			add_filter( 'pre_update_option_' . $key, static function ( $input ) use ( $value ) {
				return self::active() && ! self::$restoring ? $value : $input;
			} );
		}
		add_filter( 'pre_update_option_updraft_s3', array( __CLASS__, 's3_update' ), 10, 2 );
	}

	private static function origin() {
		return rtrim( home_url( '/' ), '/' );
	}

	private static function state() {
		$state = get_option( self::STATE, null );
		return is_array( $state ) && ( $state['origin'] ?? null ) === self::origin() ? $state : null;
	}

	public static function active() {
		return null !== self::state();
	}

	/** The legacy scheduler may run only during the verified rollback. */
	public static function suspends_policy() {
		return self::active() && ! self::$restoring;
	}

	private static function hooks() {
		return array( 'updraft_backup', 'updraft_backup_database', MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK );
	}

	/** Manual jobs and their resumptions use different hooks. */
	public static function schedule( $pre, $event ) {
		if ( self::active() && ! self::$restoring && in_array( $event->hook ?? null, self::hooks(), true ) ) {
			return false;
		}
		return $pre;
	}

	/** Leave each credential-bearing record in its original provider option. */
	public static function s3_update( $value, $previous ) {
		if ( ! self::active() || self::$restoring ) {
			return $value;
		}
		$stored = false === $previous ? array() : $previous;
		return self::s3_flags( $stored ) !== null ? self::disabled_s3( $stored ) : $previous;
	}

	private static function manual_settings() {
		return array(
			'updraft_interval'          => 'manual',
			'updraft_interval_database' => 'manual',
			'updraft_delete_local'      => '0',
			'updraft_service'           => array(),
		);
	}

	private static function keys( $data, $keys ) {
		return is_array( $data ) && count( $data ) === count( $keys ) && ! array_diff( $keys, array_keys( $data ) );
	}

	private static function fail( $reason ) {
		return new WP_Error( 'mrn_updraft_manual_only_' . $reason );
	}

	private static function enrolled( $target ) {
		$e = defined( 'MRN_UPDRAFT_MANUAL_ONLY_ENROLLMENT' ) ? MRN_UPDRAFT_MANUAL_ONLY_ENROLLMENT : null;
		if ( ! self::keys( $e, array( 'site_id', 'origin', 'pnp', 'hosting_provider', 'hummingbird', 'quality_db_only', 'replacement_qualified' ) ) ||
			! is_int( $target['site_id'] ) || $target['site_id'] < 1 || $e['site_id'] !== $target['site_id'] ||
			! is_string( $target['origin'] ) || ! preg_match( '#^https://[a-z0-9.-]+$#D', $target['origin'] ) ||
			$e['origin'] !== $target['origin'] || self::origin() !== $target['origin'] ||
			1 === preg_match( '/hummingbird/i', $target['origin'] ) ||
			true !== $e['pnp'] || false !== $e['hummingbird'] || false !== $e['quality_db_only'] ||
			true !== $e['replacement_qualified'] || ! in_array( $e['hosting_provider'], array( 'cloudpanel', 'siteground', 'wpengine' ), true ) ) {
			return false;
		}
		return ! is_multisite() && ( ! defined( 'UPDRAFTPLUS_NOAUTOBACKUPS' ) || true === UPDRAFTPLUS_NOAUTOBACKUPS );
	}

	/** Native Updraft v1 settings IDs stay stable while their activation flags change. */
	private static function s3_flags( $raw ) {
		if ( array() === $raw ) {
			return array( 'present' => false, 'flags' => array() );
		}
		if ( ! is_array( $raw ) || 1 !== ( $raw['version'] ?? null ) || ! is_array( $raw['settings'] ?? null ) ) {
			return null;
		}
		$flags = array();
		foreach ( $raw['settings'] as $id => $row ) {
			if ( ! is_array( $row ) || ! is_string( $id ) || ! preg_match( '/^s-[a-f0-9]{32}$/D', $id ) ) {
				return null;
			}
			if ( ! array_key_exists( 'instance_enabled', $row ) ) {
				$flags[ $id ] = null;
				continue;
			}
			$flag = $row['instance_enabled'];
			if ( ! in_array( $flag, array( true, false, 0, 1, '0', '1' ), true ) ) {
				return null;
			}
			$flags[ $id ] = $flag;
		}
		ksort( $flags );
		return array( 'present' => true, 'flags' => $flags );
	}

	private static function disabled_s3( $raw ) {
		if ( array() === $raw ) {
			return array( 'version' => 1, 'settings' => array() );
		}
		foreach ( $raw['settings'] as &$row ) {
			$row['instance_enabled'] = '0';
		}
		unset( $row );
		return $raw;
	}

	private static function restore_s3( $raw, $saved ) {
		$current = self::s3_flags( $raw );
		if ( null === $current || ! self::keys( $saved, array( 'present', 'flags' ) ) ||
			! is_bool( $saved['present'] ) || ! is_array( $saved['flags'] ) ||
			array_keys( $current['flags'] ) !== array_keys( $saved['flags'] ) ) {
			return null;
		}
		if ( ! $saved['present'] ) {
			// The empty versioned record prevents Updraft from generating a new instance.
			return array() === $current['flags'] ? array() : null;
		}
		if ( ! $current['present'] ) {
			return null;
		}
		foreach ( $saved['flags'] as $id => $flag ) {
			if ( ! in_array( $flag, array( null, true, false, 0, 1, '0', '1' ), true ) ) {
				return null;
			}
			if ( null === $flag ) {
				unset( $raw['settings'][ $id ]['instance_enabled'] );
			} else {
				$raw['settings'][ $id ]['instance_enabled'] = $flag;
			}
		}
		return $raw;
	}

	private static function current_settings() {
		$options = array();
		foreach ( self::manual_settings() as $key => $default ) {
			$options[ $key ] = mrn_updraft_backup_policy_get_option( $key, $default );
		}
		$services = (array) $options['updraft_service'];
		if ( ! in_array( array_values( $services ), array( array(), array( 's3' ) ), true ) || ! is_string( $options['updraft_interval'] ) ||
			! is_string( $options['updraft_interval_database'] ) || ! is_scalar( $options['updraft_delete_local'] ) ) {
			return null;
		}
		return $options;
	}

	private static function cron_busy() {
		foreach ( _get_cron_array() as $events ) {
			if ( isset( $events['updraft_backup_resume'] ) || isset( $events['updraft_backupnow_backup'] ) ) {
				return true;
			}
		}
		return false;
	}

	private static function digest( $value ) {
		return hash( 'sha256', wp_json_encode( $value ) );
	}

	private static function plan( $target, $as_of, $rollback ) {
		$active = self::state();
		if ( self::cron_busy() || ( $rollback ? null === $active : null !== $active ) ||
			( ! $rollback && mrn_updraft_backup_policy_is_excluded() ) ||
			( $rollback && ( $active['site_id'] ?? null ) !== $target['site_id'] ) ) {
			return self::fail( 'policy_state_unavailable' );
		}
		$options = self::current_settings();
		$storage = self::s3_flags( mrn_updraft_backup_policy_get_option( 'updraft_s3', array() ) );
		if ( null === $options || null === $storage || ( ! empty( $options['updraft_service'] ) && empty( $storage['flags'] ) ) ) {
			return self::fail( 'policy_state_unavailable' );
		}
		$plan = array(
			'ready'                       => true,
			'action'                      => $rollback ? 'rollback_manual_only' : 'enable_manual_only',
			'site_id'                     => $target['site_id'],
			'origin'                      => $target['origin'],
			'state_sha256'                => self::digest( array( $options, $storage, $active ) ),
			'files_schedule_before'       => $options['updraft_interval'],
			'database_schedule_before'    => $options['updraft_interval_database'],
			'remote_enabled_before'       => ! empty( $options['updraft_service'] ),
			'remote_enabled_after'        => $rollback && ! empty( $active['settings']['updraft_service'] ),
			'as_of'                       => $as_of,
			'expires_at'                  => $as_of + self::TTL,
			'historical_objects_deleted'  => false,
		);
		$plan['plan_sha256'] = self::digest( $plan );
		return $plan;
	}

	private static function checkpoint( $proof, $plan, $request_ref, $rollback ) {
		return self::keys( $proof, array( 'site_id', 'origin', 'deployment_id', 'challenge', 'purpose', 'plan_sha256', 'status', 'snapshot_id', 'issued_at', 'expires_at' ) ) &&
			$proof['site_id'] === $plan['site_id'] && $proof['origin'] === $plan['origin'] &&
			$proof['deployment_id'] === $request_ref && $proof['purpose'] === ( $rollback ? 'rollback' : 'deploy' ) &&
			$proof['plan_sha256'] === $plan['plan_sha256'] && 'complete' === $proof['status'] &&
			is_string( $proof['challenge'] ) && 1 === preg_match( '/^[a-f0-9]{32}$/D', $proof['challenge'] ) &&
			is_int( $proof['snapshot_id'] ) && $proof['snapshot_id'] > 0 && is_int( $proof['issued_at'] ) &&
			$proof['issued_at'] >= $plan['as_of'] && $proof['issued_at'] <= time() && is_int( $proof['expires_at'] ) &&
			$proof['expires_at'] > time() && $proof['expires_at'] <= $proof['issued_at'] + self::TTL;
	}

	private static function apply_settings( $options ) {
		foreach ( $options as $key => $value ) {
			mrn_updraft_backup_policy_update_option( $key, $value );
			if ( mrn_updraft_backup_policy_get_option( $key, null ) !== $value ) {
				return false;
			}
		}
		return true;
	}

	private static function enable( $target ) {
		$options = self::current_settings();
		$raw_s3  = mrn_updraft_backup_policy_get_option( 'updraft_s3', array() );
		$flags   = self::s3_flags( $raw_s3 );
		if ( null === $options || null === $flags || ! add_option( self::STATE, array( 'origin' => $target['origin'], 'site_id' => $target['site_id'], 'settings' => $options, 's3' => $flags ), '', false ) ) {
			return self::fail( 'rollback_state_unavailable' );
		}
		foreach ( self::hooks() as $hook ) {
			wp_unschedule_hook( $hook );
		}
		if ( ! self::apply_settings( self::manual_settings() + array( 'updraft_s3' => self::disabled_s3( $raw_s3 ) ) ) ) {
			return self::fail( 'manual_settings_verification_failed' );
		}
		foreach ( _get_cron_array() as $events ) {
			if ( array_intersect( self::hooks(), array_keys( $events ) ) ) {
				return self::fail( 'routine_cron_verification_failed' );
			}
		}
		return array( 'status' => 'manual_only', 'historical_objects_deleted' => false );
	}

	private static function rollback() {
		$saved = self::state();
		$options = $saved['settings'] ?? null;
		$raw_s3 = self::restore_s3( mrn_updraft_backup_policy_get_option( 'updraft_s3', array() ), $saved['s3'] ?? null );
		if ( null === $raw_s3 || ! self::keys( $options, array_keys( self::manual_settings() ) ) ) {
			return self::fail( 'rollback_state_unavailable' );
		}
		self::$restoring = true;
		try {
			if ( self::apply_settings( $options + array( 'updraft_s3' => $raw_s3 ) ) ) {
				mrn_updraft_local_retention_schedule_cleanup();
				mrn_updraft_local_retention_repair_backup_schedules();
				if ( self::legacy_schedules_restored( $options ) && delete_option( self::STATE ) ) {
					return array( 'status' => 'legacy_policy_restored', 'historical_objects_deleted' => false );
				}
			}
		} finally {
			self::$restoring = false;
		}
		foreach ( self::hooks() as $hook ) {
			wp_unschedule_hook( $hook );
		}
		self::apply_settings( self::manual_settings() + array( 'updraft_s3' => self::disabled_s3( $raw_s3 ) ) );
		return self::fail( 'rollback_verification_failed' );
	}

	private static function legacy_schedules_restored( $options ) {
		$schedules = array(
			'updraft_backup' => $options['updraft_interval'],
			'updraft_backup_database' => $options['updraft_interval_database'],
			MRN_UPDRAFT_LOCAL_RETENTION_CRON_HOOK => 'daily',
		);
		foreach ( $schedules as $hook => $interval ) {
			if ( ( false !== wp_next_scheduled( $hook ) ) !== ( 'manual' !== $interval && '' !== $interval ) ) {
				return false;
			}
		}
		return true;
	}

	/** Call only from the existing authenticated, mutation-locked Child transport. */
	public static function run( $operation, $payload, $request_ref ) {
		$write    = in_array( $operation, self::WRITE, true );
		$rollback = 'rollback_manual_only' === $operation || 'preview_manual_only_rollback' === $operation;
		$keys     = array( 'site_id', 'origin' );
		if ( $write ) {
			$keys = array_merge( $keys, array( 'as_of', 'plan_sha256', 'backup_checkpoint' ) );
		}
		if ( ! self::keys( $payload, $keys ) || ! self::enrolled( $payload ) ) {
			return self::fail( 'target_not_enrolled' );
		}
		$as_of = $write ? $payload['as_of'] : time();
		if ( ! is_int( $as_of ) || $as_of > time() || $as_of <= time() - self::TTL ) {
			return self::fail( 'plan_expired' );
		}
		$plan = self::plan( $payload, $as_of, $rollback );
		if ( ! $write || is_wp_error( $plan ) ) {
			return $plan;
		}
		if ( ! is_string( $payload['plan_sha256'] ) || ! hash_equals( $plan['plan_sha256'], $payload['plan_sha256'] ) ||
			! self::checkpoint( $payload['backup_checkpoint'], $plan, $request_ref, $rollback ) ) {
			return self::fail( 'checkpoint_or_plan_mismatch' );
		}
		return $rollback ? self::rollback() : self::enable( $payload );
	}
}
