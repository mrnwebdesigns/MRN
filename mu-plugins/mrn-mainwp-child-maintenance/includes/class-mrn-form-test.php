<?php
/**
 * One-time test pass for WPForms contact forms.
 *
 * A submission that carries the test field is refused unless it also carries a
 * valid, unused, unexpired pass for that exact form. An accepted test skips
 * CAPTCHA, sends mail only to the test address, runs no integrations and records
 * the entry so it can be verified and removed. Ordinary visitors never send the
 * test field, so nothing here changes their submissions.
 *
 * @package MRN_Updraft_Backup_Policy
 */

defined( 'ABSPATH' ) || exit;

/** Closed, off-by-default form testing. Passes are issued only from WP-CLI. */
final class MRN_Form_Test {

	const POST_KEY         = 'mrn_form_test';
	const HEADER_KEY       = 'HTTP_X_MRN_FORM_TEST';
	const QUERY_KEY        = 'mrnformtest';
	const OPTION_ENABLED   = 'mrn_form_test_enabled';
	const PASS_PREFIX      = 'mrn_ft_pass_';
	const RESULT_PREFIX    = 'mrn_ft_result_';
	const PASS_TTL         = 300;
	const RESULT_TTL       = 86400;
	const RECIPIENT_DOMAIN = 'mrnwebdesigns.com';
	const SUBJECT_PREFIX   = '[MRN FORM TEST] ';
	const MARKER           = 'automated QA test from MRN';

	/**
	 * The pass accepted for this request.
	 *
	 * @var array|null
	 */
	private static $active = null;

	/**
	 * Why the test submission in this request was refused.
	 *
	 * @var string
	 */
	private static $refusal = 'not_authorized';

	/** Register the WPForms hooks and the command. */
	public static function init() {
		add_filter( 'wpforms_process_before_form_data', array( __CLASS__, 'begin' ), PHP_INT_MAX, 2 );
		add_filter( 'wpforms_process_initial_errors', array( __CLASS__, 'gate' ), PHP_INT_MAX, 2 );
		add_action( 'template_redirect', array( __CLASS__, 'prepare_test_page' ), 0 );
		if ( defined( 'WP_CLI' ) && WP_CLI ) {
			WP_CLI::add_command( 'mrn form-test', array( __CLASS__, 'command' ) );
		}
	}

	/**
	 * Authorize a test submission before WPForms processes it.
	 *
	 * @param array $form_data Form definition.
	 * @param array $entry     Submitted data.
	 * @return array
	 */
	public static function begin( $form_data, $entry = array() ) {
		self::$active = null;
		if ( ! self::is_test_submission() ) {
			return $form_data;
		}

		$pass = self::read_pass( self::posted_value() );
		if ( ! self::enabled() ) {
			self::$refusal = 'disabled';
		} elseif ( null === $pass ) {
			self::$refusal = 'invalid_or_expired';
		} elseif ( ! is_array( $form_data ) || (int) ( $form_data['id'] ?? 0 ) !== $pass['form_id'] || (int) ( $entry['id'] ?? 0 ) !== $pass['form_id'] ) {
			self::$refusal = 'wrong_form';
		} elseif ( '' !== self::unsafe_reason( $form_data ) ) {
			self::$refusal = self::unsafe_reason( $form_data );
		} elseif ( true !== delete_transient( self::PASS_PREFIX . $pass['id'] ) ) {
			self::$refusal = 'already_used';
		} else {
			self::$active = $pass;
			self::contain();
			self::record( array( 'status' => 'authorized' ) );
		}

		return $form_data;
	}

	/**
	 * Refuse an unauthorized test submission before anything is saved or sent.
	 *
	 * @param array $errors    Current errors.
	 * @param array $form_data Form definition.
	 * @return array
	 */
	public static function gate( $errors, $form_data ) {
		if ( ! self::is_test_submission() ) {
			return $errors;
		}

		$form_id = (int) ( $form_data['id'] ?? 0 );
		$errors  = is_array( $errors ) ? $errors : array();

		if ( null === self::$active || self::$active['form_id'] !== $form_id ) {
			$errors[ $form_id ]['header'] = 'MRN form test refused: ' . self::$refusal;
			return $errors;
		}

		// CRM, mailing list, webhook and account integrations hang off these actions.
		// Notification mail is sent separately, so removing them keeps that path intact.
		remove_all_actions( 'wpforms_process_complete' );
		remove_all_actions( 'wpforms_process_complete_' . $form_id );
		remove_all_actions( 'wpforms_process_entry_saved' );
		add_action( 'wpforms_process_entry_saved', array( __CLASS__, 'capture_entry' ), 10, 4 );

		if ( ! empty( $errors[ $form_id ] ) ) {
			self::record( array( 'status' => 'validation_errors' ) );
		}

		return $errors;
	}

	/** Contain every side effect of the accepted test request. */
	private static function contain() {
		add_filter( 'wpforms_process_bypass_captcha', '__return_true', PHP_INT_MAX );
		// Queued mail would run in a later request without these safeguards.
		add_filter( 'wpforms_tasks_entry_emails_trigger_send_same_process', '__return_true', PHP_INT_MAX );
		add_filter( 'wpforms_emails_send_email_data', array( __CLASS__, 'reroute_mail' ), PHP_INT_MAX );
		add_filter( 'wp_mail', array( __CLASS__, 'reroute_mail' ), PHP_INT_MAX );
		add_filter( 'wp_mail', array( __CLASS__, 'mail_attempted' ), PHP_INT_MAX );
		add_action( 'phpmailer_init', array( __CLASS__, 'reroute_mailer' ), PHP_INT_MAX );
		add_action( 'wp_mail_succeeded', array( __CLASS__, 'mail_succeeded' ) );
		add_action( 'wp_mail_failed', array( __CLASS__, 'mail_failed' ) );
	}

	/**
	 * Send test mail to the test address only. Works for both WPForms and wp_mail data.
	 *
	 * @param array $data Mail data.
	 * @return array
	 */
	public static function reroute_mail( $data ) {
		if ( null === self::$active || ! is_array( $data ) ) {
			return $data;
		}

		$data['to']          = self::$active['recipient'];
		$data['headers']     = self::strip_recipient_headers( $data['headers'] ?? array() );
		$data['attachments'] = array();
		$subject             = (string) ( $data['subject'] ?? '' );
		if ( 0 !== strpos( $subject, self::SUBJECT_PREFIX ) ) {
			$data['subject'] = self::SUBJECT_PREFIX . $subject;
		}

		return $data;
	}

	/**
	 * Last line of defence for recipients added after the filters above.
	 *
	 * @param object $mailer PHPMailer instance.
	 */
	public static function reroute_mailer( $mailer ) {
		if ( null === self::$active ) {
			return;
		}
		$mailer->clearAllRecipients();
		$mailer->addAddress( self::$active['recipient'] );
	}

	/**
	 * Remove carbon copy and extra recipient headers.
	 *
	 * @param string|array $headers Mail headers.
	 * @return array
	 */
	private static function strip_recipient_headers( $headers ) {
		$lines = is_array( $headers ) ? $headers : preg_split( '/\r\n|\r|\n/', (string) $headers );
		$kept  = array();
		foreach ( $lines as $line ) {
			if ( is_string( $line ) && '' !== trim( $line ) && ! preg_match( '/^\s*(to|cc|bcc)\s*:/i', $line ) ) {
				$kept[] = $line;
			}
		}
		return $kept;
	}

	/**
	 * Count mail handed to WordPress, including mail a site blocks before sending.
	 *
	 * @param array $data Mail data, returned unchanged.
	 * @return array
	 */
	public static function mail_attempted( $data ) {
		self::count_mail( 'mail_attempted' );
		return $data;
	}

	/** Count mail the site reported as sent. */
	public static function mail_succeeded() {
		self::count_mail( 'mail_sent' );
	}

	/** Count mail the site reported as failed. */
	public static function mail_failed() {
		self::count_mail( 'mail_failed' );
	}

	/**
	 * Increment one mail counter on the result.
	 *
	 * @param string $key Counter name.
	 */
	private static function count_mail( $key ) {
		$result = self::result( self::$active['id'] ?? '' );
		self::record( array( $key => (int) ( $result[ $key ] ?? 0 ) + 1 ) );
	}

	/**
	 * Remember the saved entry.
	 *
	 * @param array $fields    Fields.
	 * @param array $entry     Raw data.
	 * @param array $form_data Form definition.
	 * @param int   $entry_id  Saved entry ID, zero when entries are not stored.
	 */
	public static function capture_entry( $fields, $entry, $form_data, $entry_id ) {
		self::record(
			array(
				'status'       => 'accepted',
				'entry_id'     => (int) $entry_id,
				// WPForms sends no notification for an entry it marks as spam.
				'entry_status' => self::entry_status( (int) $entry_id ),
			)
		);
	}

	/**
	 * Read the stored status of an entry.
	 *
	 * @param int $entry_id Entry ID.
	 * @return string normal, spam or another WPForms status; empty when unknown.
	 */
	private static function entry_status( $entry_id ) {
		$handler = $entry_id && function_exists( 'wpforms' ) ? wpforms()->obj( 'entry' ) : null;
		if ( ! is_object( $handler ) || ! method_exists( $handler, 'get' ) ) {
			return '';
		}
		$entry = $handler->get( $entry_id, array( 'cap' => '' ) );
		if ( ! $entry ) {
			return '';
		}
		$status = isset( $entry->status ) ? (string) $entry->status : '';
		return '' === $status ? 'normal' : $status;
	}

	/**
	 * Render the test page without the CAPTCHA widget, and keep that page out of caches.
	 *
	 * Needs both the secret header and a unique query value, so a cached copy can
	 * never be served on the address visitors use.
	 */
	public static function prepare_test_page() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Authorization is the secret pass, not a WordPress session.
		if ( empty( $_GET[ self::QUERY_KEY ] ) || empty( $_SERVER[ self::HEADER_KEY ] ) || ! self::enabled() ) {
			return;
		}
		if ( null === self::read_pass( sanitize_text_field( wp_unslash( $_SERVER[ self::HEADER_KEY ] ) ) ) ) {
			return;
		}
		if ( ! defined( 'DONOTCACHEPAGE' ) ) {
			define( 'DONOTCACHEPAGE', true );
		}
		nocache_headers();
		add_filter( 'wpforms_frontend_recaptcha_disable', '__return_true', PHP_INT_MAX );
	}

	/**
	 * Explain why a form must never be test-submitted.
	 *
	 * @param array $form_data Form definition.
	 * @return string Empty when the form is safe to test.
	 */
	public static function unsafe_reason( $form_data ) {
		foreach ( (array) ( $form_data['fields'] ?? array() ) as $field ) {
			$type = (string) ( $field['type'] ?? '' );
			if ( preg_match( '/payment|stripe|paypal|square|authorize|credit-card/i', $type ) ) {
				return 'payment_form';
			}
			if ( 'password' === $type ) {
				return 'password_form';
			}
		}
		foreach ( (array) ( $form_data['payments'] ?? array() ) as $gateway ) {
			if ( ! empty( $gateway['enable'] ) || ! empty( $gateway['enable_one_time'] ) || ! empty( $gateway['enable_recurring'] ) ) {
				return 'payment_form';
			}
		}
		if ( ! empty( $form_data['settings']['registration_enable'] ) || ! empty( $form_data['settings']['login_form_enable'] ) ) {
			return 'account_form';
		}
		return '';
	}

	/**
	 * Issue a pass for one submission of one form.
	 *
	 * @param int    $form_id   WPForms form ID.
	 * @param string $recipient Test mailbox.
	 * @return array{pass:string,id:string,expires_in:int}|string Pass details, or a refusal code.
	 */
	public static function issue( $form_id, $recipient ) {
		if ( ! self::enabled() ) {
			return 'disabled';
		}
		$recipient = strtolower( trim( (string) $recipient ) );
		$suffix    = '@' . self::RECIPIENT_DOMAIN;
		if ( ! is_email( $recipient ) || substr( $recipient, -strlen( $suffix ) ) !== $suffix ) {
			return 'recipient_not_allowed';
		}
		$form = get_post( (int) $form_id );
		if ( ! $form || 'wpforms' !== $form->post_type || 'publish' !== $form->post_status ) {
			return 'form_not_found';
		}
		$form_data = json_decode( $form->post_content, true );
		if ( ! is_array( $form_data ) ) {
			return 'form_not_found';
		}
		if ( '' !== self::unsafe_reason( $form_data ) ) {
			return self::unsafe_reason( $form_data );
		}

		$id    = bin2hex( random_bytes( 16 ) );
		$token = bin2hex( random_bytes( 32 ) );
		set_transient(
			self::PASS_PREFIX . $id,
			array(
				'token_hash' => hash( 'sha256', $token ),
				'form_id'    => (int) $form_id,
				'recipient'  => $recipient,
				'expires_at' => time() + self::PASS_TTL,
			),
			self::PASS_TTL
		);
		set_transient(
			self::RESULT_PREFIX . $id,
			array(
				'status'  => 'issued',
				'form_id' => (int) $form_id,
			),
			self::RESULT_TTL
		);

		return array(
			'pass'       => $id . '.' . $token,
			'id'         => $id,
			'expires_in' => self::PASS_TTL,
		);
	}

	/**
	 * Read the outcome of a pass.
	 *
	 * @param string $id Pass ID.
	 * @return array
	 */
	public static function result( $id ) {
		if ( ! preg_match( '/^[a-f0-9]{32}$/D', (string) $id ) ) {
			return array();
		}
		$result = get_transient( self::RESULT_PREFIX . $id );
		return is_array( $result ) ? $result : array();
	}

	/**
	 * Delete the entry a test created, after proving it is that test entry.
	 *
	 * @param string $id Pass ID.
	 * @return string deleted, no_entry, or a refusal code.
	 */
	public static function cleanup( $id ) {
		$result   = self::result( $id );
		$entry_id = (int) ( $result['entry_id'] ?? 0 );
		if ( ! $entry_id ) {
			return 'no_entry';
		}
		$handler = function_exists( 'wpforms' ) ? wpforms()->obj( 'entry' ) : null;
		if ( ! is_object( $handler ) || ! method_exists( $handler, 'get' ) || ! method_exists( $handler, 'delete' ) ) {
			return 'entries_unavailable';
		}
		$entry = $handler->get( $entry_id, array( 'cap' => '' ) );
		if ( ! $entry ) {
			return 'no_entry';
		}
		if ( (int) $entry->form_id !== (int) $result['form_id'] || false === stripos( (string) $entry->fields, self::MARKER ) ) {
			return 'not_a_test_entry';
		}
		if ( ! $handler->delete( $entry_id, array( 'cap' => '' ) ) ) {
			return 'delete_failed';
		}
		$result['entry_deleted'] = true;
		set_transient( self::RESULT_PREFIX . $id, $result, self::RESULT_TTL );
		return 'deleted';
	}

	/**
	 * Manage form testing.
	 *
	 * ## OPTIONS
	 *
	 * <action>
	 * : enable, disable, forms, grant, result or cleanup.
	 *
	 * [<target>]
	 * : Form ID for grant; pass ID for result and cleanup.
	 *
	 * [--recipient=<email>]
	 * : Test mailbox for grant.
	 *
	 * @param array $args       Positional arguments.
	 * @param array $assoc_args Named arguments.
	 */
	public static function command( $args, $assoc_args ) {
		$action = $args[0] ?? '';
		$target = $args[1] ?? '';
		$output = array();

		if ( 'enable' === $action || 'disable' === $action ) {
			update_option( self::OPTION_ENABLED, 'enable' === $action ? '1' : '0', false );
			$output = array( 'enabled' => self::enabled() );
		} elseif ( 'forms' === $action ) {
			$output = self::forms();
		} elseif ( 'grant' === $action ) {
			$output = self::issue( (int) $target, $assoc_args['recipient'] ?? '' );
			if ( is_string( $output ) ) {
				WP_CLI::error( $output );
			}
		} elseif ( 'result' === $action ) {
			$output = self::result( $target );
		} elseif ( 'cleanup' === $action ) {
			$output = array( 'cleanup' => self::cleanup( $target ) );
		} else {
			WP_CLI::error( 'Use enable, disable, forms, grant, result or cleanup.' );
		}

		WP_CLI::line( wp_json_encode( $output ) );
	}

	/** @return array Published forms and whether each can be tested. */
	private static function forms() {
		$list  = array();
		$forms = get_posts(
			array(
				'post_type'   => 'wpforms',
				'post_status' => 'publish',
				'numberposts' => 100,
			)
		);
		foreach ( $forms as $form ) {
			$data   = json_decode( $form->post_content, true );
			$list[] = array(
				'id'      => (int) $form->ID,
				'title'   => $form->post_title,
				'captcha' => ! empty( $data['settings']['recaptcha'] ),
				'refused' => is_array( $data ) ? self::unsafe_reason( $data ) : 'unreadable',
			);
		}
		return $list;
	}

	/** @return bool Whether this site allows form testing. */
	private static function enabled() {
		return '1' === (string) get_option( self::OPTION_ENABLED, '0' );
	}

	/** @return bool Whether the request claims to be a test. */
	private static function is_test_submission() {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Visitor forms have no session; the secret pass is the authorization.
		return isset( $_POST[ self::POST_KEY ] );
	}

	/** @return string The submitted pass. */
	private static function posted_value() {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified against the stored hash in read_pass().
		$value = isset( $_POST[ self::POST_KEY ] ) && is_string( $_POST[ self::POST_KEY ] ) ? sanitize_text_field( wp_unslash( $_POST[ self::POST_KEY ] ) ) : '';
		return $value;
	}

	/**
	 * Verify a pass without using it up.
	 *
	 * @param string $value Pass in id.token form.
	 * @return array|null
	 */
	private static function read_pass( $value ) {
		if ( ! preg_match( '/^([a-f0-9]{32})\.([a-f0-9]{64})$/D', (string) $value, $match ) ) {
			return null;
		}
		$state = get_transient( self::PASS_PREFIX . $match[1] );
		if ( ! is_array( $state ) || (int) ( $state['expires_at'] ?? 0 ) < time() || ! hash_equals( (string) ( $state['token_hash'] ?? '' ), hash( 'sha256', $match[2] ) ) ) {
			return null;
		}
		return array(
			'id'        => $match[1],
			'form_id'   => (int) $state['form_id'],
			'recipient' => (string) $state['recipient'],
		);
	}

	/**
	 * Merge values into the stored result of the active pass.
	 *
	 * @param array $values Result values.
	 */
	private static function record( $values ) {
		if ( null === self::$active ) {
			return;
		}
		$id = self::$active['id'];
		set_transient( self::RESULT_PREFIX . $id, array_merge( self::result( $id ), $values ), self::RESULT_TTL );
	}
}
