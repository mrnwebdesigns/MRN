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
$page     = 0;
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
		foreach ( array( 'publish_pages', 'edit_others_posts', 'upload_files', 'mrn_edit_global_content', 'delete_others_pages', 'delete_published_posts', 'mrn_manage_navigation_menus', 'wpforms_create_forms', 'wpforms_edit_others_forms', 'wpforms_view_entries_others_forms' ) as $cap ) {
			$assert( true, current_user_can( $cap ), "Editorial capability is available: {$cap}" );
		}
		foreach ( array( 'manage_options', 'edit_theme_options', 'install_plugins', 'edit_files', 'unfiltered_html', 'delete_users', 'wpforms_delete_own_forms', 'wpforms_delete_entries_own_forms' ) as $cap ) {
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

	// Deleting stays recoverable: Trash and restore work, erasing and media deletion do not.
	wp_set_current_user( $administrator );
	$page  = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => "roles-qa-{$token}" ) );
	$media = wp_insert_post( array( 'post_type' => 'attachment', 'post_status' => 'inherit', 'post_title' => "roles-qa-{$token}", 'post_mime_type' => 'image/png' ) );
	foreach ( array( $editor, $advanced ) as $user_id ) {
		wp_set_current_user( $user_id );
		$assert( true, current_user_can( 'delete_post', $page ), 'Editors can delete a page written by someone else' );
		$assert( false, wp_delete_post( $page, true ), 'Editors cannot erase a published page' );
		wp_trash_post( $page );
		$assert( 'trash', get_post_status( $page ), 'Editors can move a page to the Trash' );
		$assert( false, wp_delete_post( $page, true ), 'Editors cannot erase a page from the Trash' );
		wp_untrash_post( $page );
		$assert( 'draft', get_post_status( $page ), 'Editors can restore a page from the Trash' );
		wp_update_post( array( 'ID' => $page, 'post_status' => 'publish' ) );
		$assert( false, current_user_can( 'delete_post', $media ), 'Editors cannot delete media' );
	}
	wp_set_current_user( $administrator );
	$assert( true, current_user_can( 'delete_post', $media ), 'Administrator can delete media' );
	wp_delete_attachment( $media, true );
	$assert( true, wp_delete_post( $page, true ) instanceof WP_Post, 'Administrator can erase a page' );
	$page = 0;

	// A site on the first role policy receives the added grants once.
	$stored = get_role( 'editor' );
	$stored->remove_cap( 'delete_pages' );
	$stored->add_cap( 'manage_options' );
	update_option( 'mrn_editor_roles_version', 1 );
	mrn_editor_install_roles();
	$stored = get_role( 'editor' );
	$assert( true, $stored->has_cap( 'delete_pages' ), 'The upgrade adds deletion' );
	$assert( false, isset( $stored->capabilities['manage_options'] ), 'The upgrade still removes settings access' );
	$stored->remove_cap( 'delete_pages' );
	mrn_editor_install_roles();
	$assert( false, get_role( 'editor' )->has_cap( 'delete_pages' ), 'A later site-specific removal is kept' );
	get_role( 'editor' )->add_cap( 'delete_pages' );
	wp_set_current_user( $editor );

	// A real ACF save by an Editor keeps allowed HTML and drops scripts.
	$submitted = array(
		'class'    => '<span class="two words">x</span>',
		'https'    => '<a href="https://example.com/x/">x</a>',
		'relative' => '<a href="/about/">x</a>',
		'image'    => '<img alt="A b" src="https://example.com/a.jpg">',
		'url'      => 'https://example.com/?a=1&region=2',
		'script'   => '<p>Safe</p><script>alert(1)</script>',
	);
	$fields    = array();
	foreach ( array_keys( $submitted ) as $name ) {
		$fields[] = array(
			'key'   => "field_html_qa_{$name}",
			'name'  => "html_qa_{$name}",
			'label' => $name,
			'type'  => 'textarea',
		);
	}
	acf_add_local_field_group(
		array(
			'key'      => 'group_html_qa',
			'title'    => 'HTML filter QA',
			'fields'   => $fields,
			'location' => array( array( array( 'param' => 'post_type', 'operator' => '==', 'value' => 'page' ) ) ),
		)
	);
	$page = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'draft', 'post_title' => "roles-qa-{$token}" ), true );
	if ( is_wp_error( $page ) ) {
		throw new RuntimeException( esc_html( $page->get_error_message() ) );
	}
	$values = array();
	foreach ( $submitted as $name => $value ) {
		$values[ "field_html_qa_{$name}" ] = $value;
	}
	acf_save_post( $page, wp_slash( $values ) );
	foreach ( array( 'class', 'https', 'relative', 'image' ) as $name ) {
		$assert( $submitted[ $name ], get_post_meta( $page, "html_qa_{$name}", true ), "An Editor save keeps allowed HTML: {$name}" );
	}
	$assert( 'https://example.com/?a=1&amp;region=2', get_post_meta( $page, 'html_qa_url', true ), 'An Editor save keeps URL parameters' );
	$script = get_post_meta( $page, 'html_qa_script', true );
	$assert( true, str_starts_with( $script, '<p>Safe</p>' ) && ! str_contains( $script, '<script' ), 'An Editor save drops scripts' );

	wp_set_current_user( $advanced );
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
			// Separators keep chance runs such as aaa or 321 out; Wordfence rejects those as weak.
			'password' => 'Aa!' . implode( '-', str_split( bin2hex( random_bytes( 16 ) ) ) ),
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
	if ( is_int( $page ) && $page ) {
		wp_delete_post( $page, true );
	}
	unset( $_POST['acf'] );
	foreach ( $users as $id ) {
		wp_delete_user( $id );
	}
}

echo wp_json_encode( array( 'passed' => true ) );
