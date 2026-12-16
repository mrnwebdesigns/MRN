<?php
/**
 * Exercise the installed editor policy on a disposable WordPress site.
 *
 * @package MRNEditorLockdown
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI || 'local' !== wp_get_environment_type() || ! in_array( wp_parse_url( home_url(), PHP_URL_HOST ), array( '127.0.0.1', 'localhost' ), true ) ) {
	throw new RuntimeException( 'Editor role verification requires a local loopback fixture.' );
}

require_once ABSPATH . 'wp-admin/includes/user.php';

$assert = static function ( $expected, $actual, $message ) {
	if ( $expected !== $actual ) {
		throw new RuntimeException( esc_html( $message . ' (actual: ' . wp_json_encode( $actual ) . ')' ) );
	}
};

$users    = array();
$previous = get_current_user_id();
$token    = bin2hex( random_bytes( 8 ) );
$create   = static function ( $role ) use ( &$users, $token ) {
	$id = wp_insert_user(
		array(
			'user_login' => "roles-qa-{$token}-{$role}",
			'user_pass'  => wp_generate_password(),
			'role'       => $role,
		)
	);
	if ( is_wp_error( $id ) ) {
		throw new RuntimeException( esc_html( $id->get_error_message() ) );
	}
	$users[] = $id;
	return $id;
};
$request  = static function ( $method, $path, $params ) {
	$request = new WP_REST_Request( $method, '/wp/v2/users' . $path );
	foreach ( $params as $key => $value ) {
		$request->set_param( $key, $value );
	}
	return rest_do_request( $request );
};

try {
	$administrator = $create( 'administrator' );
	$editor        = $create( 'editor' );
	$advanced      = $create( 'mrn_editor_advanced' );
	$subscriber    = $create( 'subscriber' );
	$protected     = $create( 'author' );
	$protected_user = get_userdata( $protected );
	$protected_user->add_cap( 'manage_options' );

	wp_set_current_user( $administrator );
	$assert( true, current_user_can( 'manage_options' ), 'Administrator retains settings access' );
	$assert( true, current_user_can( 'mrn_edit_global_content' ), 'Administrator retains editorial options access' );

	foreach ( array( $editor, $advanced ) as $user_id ) {
		wp_set_current_user( $user_id );
		foreach ( array( 'publish_pages', 'edit_others_posts', 'upload_files', 'mrn_edit_global_content', 'wpforms_create_forms', 'wpforms_view_entries_own_forms' ) as $cap ) {
			$assert( true, current_user_can( $cap ), "Editorial capability is available: {$cap}" );
		}
		foreach ( array( 'manage_options', 'edit_theme_options', 'install_plugins', 'unfiltered_html', 'delete_others_pages', 'wpforms_view_entries_others_forms', 'wpforms_delete_entries_own_forms' ) as $cap ) {
			$assert( false, current_user_can( $cap ), "Sensitive capability is denied: {$cap}" );
		}
	}
	wp_set_current_user( $editor );
	foreach ( array( 'mrn-business-information', 'mrn-header-utility-message', 'mrn-footer-copy', 'mrn-404-page' ) as $slug ) {
		$page = acf_get_options_page( $slug );
		$assert( 'mrn_edit_global_content', $page['capability'] ?? '', "ACF page uses the content capability: {$slug}" );
	}
	$settings_page = acf_get_options_page( 'mrn-theme-header-footer' );
	$assert( 'edit_theme_options', $settings_page['capability'] ?? '', 'Layout options retain theme-admin authorization' );
	$assert( false, current_user_can( 'create_users' ), 'Editor cannot create accounts' );
	$assert( true, current_user_can( 'edit_user', $editor ), 'Editor retains profile access' );
	$assert( false, current_user_can( 'edit_user', $subscriber ), 'Editor cannot edit another user' );

	$navigation_capability = 'mrn_manage_navigation_menus';
	$assert( false, current_user_can( $navigation_capability ), 'Editor has no dedicated navigation capability' );
	wp_set_current_user( $advanced );
	$assert( true, current_user_can( $navigation_capability ), 'Advanced has the dedicated navigation capability' );
	$assert( true, current_user_can( 'edit_user', $subscriber ), 'Advanced can edit an approved account' );
	$assert( true, current_user_can( 'promote_user', $subscriber ), 'Advanced can change an approved role' );
	$assert( true, current_user_can( 'create_users' ), 'Advanced can create users when the default role is safe' );
	$assert( false, current_user_can( 'delete_user', $subscriber ), 'Advanced cannot delete accounts' );
	foreach ( array( $administrator, $protected, $advanced ) as $target ) {
		$assert( false, current_user_can( 'promote_user', $target ), 'Advanced cannot promote a privileged account or itself' );
	}
	$assert( false, current_user_can( 'edit_user', $administrator ), 'Advanced cannot edit Administrator' );
	$assert( false, current_user_can( 'edit_user', $protected ), 'Advanced cannot edit an account with direct grants' );
	$assert( false, current_user_can( 'create_app_password', $subscriber ), 'Advanced cannot create application passwords' );

	$assert( false, isset( get_editable_roles()['administrator'] ), 'Administrator is outside the assignable role list' );
	$assert( true, isset( get_editable_roles()['editor'] ), 'Editor is assignable' );
	$assert( true, isset( get_editable_roles()['subscriber'] ), 'Subscriber is assignable' );

	$assert( 403, $request( 'POST', "/{$subscriber}", array( 'roles' => array( 'administrator' ) ) )->get_status(), 'REST refuses Administrator assignment' );
	$assert( 403, $request( 'POST', "/{$administrator}", array( 'name' => 'Forbidden change' ) )->get_status(), 'REST refuses Administrator profile edits' );
	$assert( 200, $request( 'POST', "/{$subscriber}", array( 'name' => 'Approved change' ) )->get_status(), 'REST permits editing an approved account' );

	$created = $request(
		'POST',
		'',
		array(
			'username' => "roles-qa-{$token}-invited",
			'email'    => "roles-qa-{$token}@example.test",
			'password' => wp_generate_password( 32, false ) . 'Aa!42',
			'roles'    => array( 'editor' ),
		)
	);
	if ( isset( $created->get_data()['id'] ) ) {
		$users[] = (int) $created->get_data()['id'];
	}
	$assert( 201, $created->get_status(), 'REST allows creating a regular Editor. Error code: ' . ( $created->get_data()['code'] ?? 'none' ) );

	$editor_user = get_userdata( $editor );
	$editor_user->add_cap( 'manage_options' );
	$editor_user->add_role( 'mrn_editor_advanced' );
	wp_set_current_user( $editor );
	$assert( false, current_user_can( 'manage_options' ), 'Direct grants do not override the editor boundary' );
	$assert( false, current_user_can( 'create_users' ), 'Mixed editor roles cannot delegate users' );
} finally {
	wp_set_current_user( $previous );
	foreach ( $users as $id ) {
		wp_delete_user( $id );
	}
}

echo wp_json_encode( array( 'passed' => true ) );
