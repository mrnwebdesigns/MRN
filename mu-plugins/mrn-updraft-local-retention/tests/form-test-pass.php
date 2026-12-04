<?php
/**
 * Behaviour test for the one-time form test pass.
 */

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');

$hooks = array();
$transients = array();
$options = array();
$posts = array();
$entries = array();

function add_filter($hook, $cb, $priority = 10, $args = 1) { global $hooks; $hooks[$hook][] = $cb; return true; }
function add_action($hook, $cb, $priority = 10, $args = 1) { return add_filter($hook, $cb, $priority, $args); }
function remove_all_actions($hook) { global $hooks; unset($hooks[$hook]); }
function set_transient($key, $value, $ttl) { global $transients; $transients[$key] = $value; return true; }
function get_transient($key) { global $transients; return $transients[$key] ?? false; }
function delete_transient($key) { global $transients; if (!array_key_exists($key, $transients)) { return false; } unset($transients[$key]); return true; }
function get_option($key, $default = false) { global $options; return $options[$key] ?? $default; }
function update_option($key, $value) { global $options; $options[$key] = $value; return true; }
function is_email($value) { return (bool) filter_var($value, FILTER_VALIDATE_EMAIL); }
function get_post($id) { global $posts; return $posts[$id] ?? null; }
function sanitize_text_field($value) { return trim((string) $value); }
function wp_unslash($value) { return $value; }
function esc_html($value) { return htmlspecialchars((string) $value, ENT_QUOTES); }

final class Entry_Handler {
	public function get($id, $args = array()) { global $entries; return $entries[$id] ?? null; }
	public function delete($id, $args = array()) { global $entries; unset($entries[$id]); return true; }
}
final class WPForms_Stub { public function obj($name) { return new Entry_Handler(); } }
function wpforms() { return new WPForms_Stub(); }

require dirname(__DIR__) . '/includes/class-mrn-form-test.php';

$failures = 0;
function check(string $label, bool $ok): void { global $failures; if (!$ok) { ++$failures; echo 'FAIL: ' . esc_html($label) . "\n"; } }

$contact = array('id' => 5, 'fields' => array(array('type' => 'email'), array('type' => 'textarea')), 'settings' => array('recaptcha' => '1'));
$paid = array('id' => 6, 'fields' => array(array('type' => 'payment-single')), 'settings' => array());
$login = array('id' => 7, 'fields' => array(array('type' => 'password')), 'settings' => array());
foreach (array(5 => $contact, 6 => $paid, 7 => $login) as $id => $data) {
	$posts[$id] = (object) array('ID' => $id, 'post_type' => 'wpforms', 'post_status' => 'publish', 'post_content' => json_encode($data));
}

function submit(array $form, ?string $pass): array {
	global $hooks;
	$hooks = array('wpforms_process_complete' => array('crm'), 'wpforms_process_complete_5' => array('webhook'), 'wpforms_process_entry_saved' => array('sheet'));
	$_POST = null === $pass ? array() : array('mrn_form_test' => $pass);
	MRN_Form_Test::begin($form, array('id' => $form['id']));
	return MRN_Form_Test::gate(array(), $form);
}
function refused(array $errors, int $id, string $reason): bool { return ($errors[$id]['header'] ?? '') === 'MRN form test refused: ' . $reason; }

// An ordinary visitor is untouched.
$errors = submit($contact, null);
check('visitor has no errors', array() === $errors);
check('visitor keeps integrations', array('crm') === $hooks['wpforms_process_complete']);
check('visitor gets no CAPTCHA bypass', !isset($hooks['wpforms_process_bypass_captcha']));

// Off by default.
check('issue refused while disabled', 'disabled' === MRN_Form_Test::issue(5, 'qa@mrnwebdesigns.com'));
check('test field refused while disabled', refused(submit($contact, str_repeat('a', 32) . '.' . str_repeat('b', 64)), 5, 'disabled'));
check('no bypass while disabled', !isset($hooks['wpforms_process_bypass_captcha']));

$options['mrn_form_test_enabled'] = '1';
check('outside recipient refused', 'recipient_not_allowed' === MRN_Form_Test::issue(5, 'someone@example.com'));
check('lookalike domain refused', 'recipient_not_allowed' === MRN_Form_Test::issue(5, 'qa@evilmrnwebdesigns.com'));
check('payment form refused', 'payment_form' === MRN_Form_Test::issue(6, 'qa@mrnwebdesigns.com'));
check('password form refused', 'password_form' === MRN_Form_Test::issue(7, 'qa@mrnwebdesigns.com'));
check('gateway-enabled form is unsafe', 'payment_form' === MRN_Form_Test::unsafe_reason(array('payments' => array('stripe' => array('enable' => '1')))));
check('account form is unsafe', 'account_form' === MRN_Form_Test::unsafe_reason(array('settings' => array('registration_enable' => '1'))));

// Garbage, wrong token, wrong form and expiry all fail closed.
check('garbage refused', refused(submit($contact, 'nonsense'), 5, 'invalid_or_expired'));
$grant = MRN_Form_Test::issue(5, 'QA@mrnwebdesigns.com');
check('grant issued', is_array($grant));
check('wrong token refused', refused(submit($contact, $grant['id'] . '.' . str_repeat('0', 64)), 5, 'invalid_or_expired'));
$other = array('id' => 8) + $contact;
check('wrong form refused', refused(submit($other, $grant['pass']), 8, 'wrong_form'));
check('wrong form does not spend the pass', isset($transients['mrn_ft_pass_' . $grant['id']]));
$late = MRN_Form_Test::issue(5, 'qa@mrnwebdesigns.com');
$transients['mrn_ft_pass_' . $late['id']]['expires_at'] = time() - 1;
check('expired refused', refused(submit($contact, $late['pass']), 5, 'invalid_or_expired'));
check('expired gets no bypass', !isset($hooks['wpforms_process_bypass_captcha']));

// A valid pass is accepted once, contained and recorded.
$errors = submit($contact, $grant['pass']);
check('accepted without errors', array() === $errors);
check('CAPTCHA bypass added', isset($hooks['wpforms_process_bypass_captcha']));
check('mail is not queued', isset($hooks['wpforms_tasks_entry_emails_trigger_send_same_process']));
check('integrations removed', !isset($hooks['wpforms_process_complete']) && !isset($hooks['wpforms_process_complete_5']));
check('only our entry hook remains', array(array('MRN_Form_Test', 'capture_entry')) === $hooks['wpforms_process_entry_saved']);

$mail = MRN_Form_Test::reroute_mail(array('to' => 'client@example.com', 'subject' => 'New Entry', 'headers' => "From: Site <a@b.com>\r\nCc: boss@example.com\r\nBCC: x@example.com\r\nReply-To: v@example.com", 'attachments' => array('/tmp/x')));
check('recipient replaced', 'qa@mrnwebdesigns.com' === $mail['to']);
check('copies removed', array('From: Site <a@b.com>', 'Reply-To: v@example.com') === $mail['headers']);
check('attachments removed', array() === $mail['attachments']);
check('subject marked once', '[MRN FORM TEST] New Entry' === MRN_Form_Test::reroute_mail($mail)['subject']);

$mailer = new class() {
	public $to = array('client@example.com', 'bcc@example.com');
	public function clearAllRecipients() { $this->to = array(); }
	public function addAddress($address) { $this->to[] = $address; }
};
MRN_Form_Test::reroute_mailer($mailer);
check('mailer holds only the test address', array('qa@mrnwebdesigns.com') === $mailer->to);

check('attempt passes data through', array('to' => 'x') === MRN_Form_Test::mail_attempted(array('to' => 'x')));
MRN_Form_Test::mail_succeeded();
$entries[41] = (object) array('form_id' => 5, 'fields' => '', 'status' => 'spam');
MRN_Form_Test::capture_entry(array(), array(), $contact, 41);
$result = MRN_Form_Test::result($grant['id']);
check('result recorded', 'accepted' === $result['status'] && 41 === $result['entry_id'] && 1 === $result['mail_sent']);
check('attempts and entry status recorded', 1 === $result['mail_attempted'] && 'spam' === $result['entry_status']);

check('second use refused', refused(submit($contact, $grant['pass']), 5, 'invalid_or_expired'));

// Cleanup deletes only the recorded test entry.
$entries[41] = (object) array('form_id' => 99, 'fields' => 'automated QA test from MRN');
check('other form entry kept', 'not_a_test_entry' === MRN_Form_Test::cleanup($grant['id']) && isset($entries[41]));
$entries[41] = (object) array('form_id' => 5, 'fields' => 'a real enquiry');
check('real enquiry kept', 'not_a_test_entry' === MRN_Form_Test::cleanup($grant['id']) && isset($entries[41]));
$entries[41] = (object) array('form_id' => 5, 'fields' => '{"v":"This is an automated QA test from MRN maintenance"}');
check('test entry deleted', 'deleted' === MRN_Form_Test::cleanup($grant['id']) && !isset($entries[41]));
check('unknown pass has nothing to delete', 'no_entry' === MRN_Form_Test::cleanup('nope'));

echo 0 === $failures ? "form-test-pass: all checks passed\n" : 'form-test-pass: ' . (int) $failures . " failed\n";
exit(0 === $failures ? 0 : 1);
