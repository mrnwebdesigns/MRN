<?php
/**
 * Capability policy for the MRN Stack content editor roles.
 *
 * @package MRNEditorLockdown
 */

defined( 'ABSPATH' ) || exit;

/**
 * Return the baseline content capabilities shared by both editor roles.
 *
 * @return string[]
 */
function mrn_editor_content_capabilities() {
	return array(
		'read',
		'edit_posts',
		'edit_others_posts',
		'edit_published_posts',
		'edit_private_posts',
		'publish_posts',
		'read_private_posts',
		'edit_pages',
		'edit_others_pages',
		'edit_published_pages',
		'edit_private_pages',
		'publish_pages',
		'read_private_pages',
		'upload_files',
		'manage_categories',
		'moderate_comments',
		'duplicate_posts',
		'duplicate_others_posts',
		'mrn_edit_global_content',
		'wpforms_create_forms',
		'wpforms_view_own_forms',
		'wpforms_view_others_forms',
		'wpforms_edit_own_forms',
		'wpforms_view_entries_own_forms',
	);
}

/**
 * Return native WPForms grants a site admin can opt into per role.
 *
 * @return string[]
 */
function mrn_editor_optional_form_capabilities() {
	return array( 'wpforms_edit_others_forms', 'wpforms_view_entries_others_forms' );
}

/**
 * Persist the portable role baseline when this policy first lands on a site.
 *
 * User administration is granted at check time by this MU plugin. A database
 * copy with AME alone must not inherit unrestricted core user administration.
 *
 * @return void
 */
function mrn_editor_install_roles() {
	if ( wp_installing() || 1 === (int) get_option( 'mrn_editor_roles_version' ) ) {
		return;
	}

	$editor = get_role( 'editor' );
	if ( ! $editor ) {
		return;
	}

	$caps     = array_fill_keys( mrn_editor_content_capabilities(), true );
	$advanced = get_role( 'mrn_editor_advanced' );
	if ( ! $advanced ) {
		$advanced = add_role( 'mrn_editor_advanced', __( 'Editor-Advanced', 'mrn-editor-lockdown' ), $caps );
	}
	if ( ! $advanced ) {
		return;
	}

	$approved = array_merge( $caps, array_fill_keys( mrn_editor_optional_form_capabilities(), true ) );
	foreach ( array( $editor, $advanced ) as $role ) {
		foreach ( $caps as $cap => $grant ) {
			if ( ! $role->has_cap( $cap ) ) {
				$role->add_cap( $cap, $grant );
			}
		}

		foreach ( array_keys( array_diff_key( $role->capabilities, $approved ) ) as $cap ) {
			$role->remove_cap( $cap );
		}
	}

	update_option( 'mrn_editor_roles_version', 1 );
}
add_action( 'init', 'mrn_editor_install_roles', 1 );

/**
 * Identify accounts subject to the content editor boundary, including users
 * with multiple roles or individually granted capabilities.
 *
 * @param WP_User $user Account to check.
 * @return bool
 */
function mrn_editor_is_managed( WP_User $user ) {
	return (bool) array_intersect( array( 'editor', 'mrn_editor_advanced' ), $user->roles );
}

/**
 * List explicitly assignable roles whose current grants remain safe.
 *
 * @return array<string, array>
 */
function mrn_editor_assignable_roles() {
	$allowed = array_fill_keys(
		array_merge(
			mrn_editor_content_capabilities(),
			mrn_editor_optional_form_capabilities(),
			array(
				'delete_posts',
				'delete_others_posts',
				'delete_published_posts',
				'delete_private_posts',
				'delete_pages',
				'delete_others_pages',
				'delete_published_pages',
				'delete_private_pages',
				'manage_links',
			),
			array_map( static function ( $level ) {
				return 'level_' . $level;
			}, range( 0, 7 ) )
		),
		true
	);

	$roles = array_intersect_key( wp_roles()->roles, array_flip( array( 'editor', 'author', 'contributor', 'subscriber' ) ) );
	return array_filter(
		$roles,
		static function ( $role ) use ( $allowed ) {
			return ! array_diff_key( array_filter( $role['capabilities'] ), $allowed );
		}
	);
}

/**
 * Allow native user management only for a single-site Editor-Advanced account.
 *
 * @param WP_User $user Account to check.
 * @return bool
 */
function mrn_editor_can_delegate_users( WP_User $user ) {
	return array( 'mrn_editor_advanced' ) === array_values( $user->roles ) && ! is_multisite();
}

/**
 * Recognize the native navigation editor and the core AJAX actions it uses.
 *
 * @return bool
 */
function mrn_editor_is_navigation_request() {
	global $pagenow;

	if ( ! is_admin() || is_network_admin() || is_user_admin() ) {
		return false;
	}

	if ( wp_doing_ajax() ) {
		// Match core's exact action name. The core handlers authorize the actual operations.
		$action = $_REQUEST['action'] ?? ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended, WordPress.Security.ValidatedSanitizedInput -- Exact allowlist comparison below.
		return 'admin-ajax.php' === $pagenow && in_array(
			$action,
			array( 'add-menu-item', 'menu-get-metabox', 'menu-locations-save', 'menu-quick-search' ),
			true
		);
	}

	return 'nav-menus.php' === $pagenow && ! isset( $_GET['page'] );
}

/**
 * Give Editor-Advanced a direct link to the native navigation editor.
 *
 * @return void
 */
function mrn_editor_add_navigation_menu() {
	if ( current_user_can( 'mrn_manage_navigation_menus' ) ) {
		add_menu_page(
			__( 'Menus', 'mrn-editor-lockdown' ),
			__( 'Menus', 'mrn-editor-lockdown' ),
			'mrn_manage_navigation_menus',
			'nav-menus.php',
			'',
			'dashicons-menu'
		);
	}
}
add_action( 'admin_menu', 'mrn_editor_add_navigation_menu' );

/**
 * Enforce the Stack allowlist even when AME uses capability comparisons for
 * roles with no explicit configuration.
 *
 * @param array $roles Roles returned by earlier filters.
 * @return array
 */
function mrn_editor_limit_role_assignments( $roles ) {
	$actor = wp_get_current_user();
	if ( ! mrn_editor_is_managed( $actor ) ) {
		return $roles;
	}
	return mrn_editor_can_delegate_users( $actor ) ? mrn_editor_assignable_roles() : array();
}
add_filter( 'editable_roles', 'mrn_editor_limit_role_assignments', PHP_INT_MAX );

/**
 * Check a delegated target, rejecting peers, elevated roles and direct grants.
 *
 * @param int $user_id Target account.
 * @return bool
 */
function mrn_editor_is_delegated_target( $user_id ) {
	$target = get_userdata( $user_id );
	if ( ! $target || 1 !== count( $target->roles ) || WP_Application_Passwords::get_user_application_passwords( $user_id ) ) {
		return false;
	}

	$role = reset( $target->roles );
	return isset( mrn_editor_assignable_roles()[ $role ] ) && ! array_diff_key( $target->caps, array( $role => true ) );
}

/**
 * Enforce the target boundary before WordPress checks primitive capabilities.
 *
 * @param string[] $required Primitive capabilities required by core.
 * @param string   $cap      Requested capability.
 * @param int      $user_id  Actor ID.
 * @param array    $args     Object IDs supplied by core.
 * @return string[]
 */
function mrn_editor_map_capabilities( $required, $cap, $user_id, $args ) {
	// Core uses a broad permission for Menus. Remap only direct checks on its native routes.
	if ( 'edit_theme_options' === $cap && mrn_editor_is_navigation_request() && get_current_user_id() === $user_id ) {
		$actor = get_userdata( $user_id );
		if ( $actor && mrn_editor_can_delegate_users( $actor ) ) {
			return array( 'mrn_manage_navigation_menus' );
		}
	}

	if ( ! in_array( $cap, array( 'mrn_edit_global_content', 'edit_user', 'promote_user', 'delete_user', 'remove_user', 'create_app_password', 'list_app_passwords', 'read_app_password', 'edit_app_password', 'delete_app_password', 'delete_app_passwords' ), true ) ) {
		return $required;
	}

	$actor = get_userdata( $user_id );
	if ( ! $actor ) {
		return $required;
	}
	if ( ! mrn_editor_is_managed( $actor ) ) {
		return 'mrn_edit_global_content' === $cap ? array( 'edit_theme_options' ) : $required;
	}

	$target_id = isset( $args[0] ) ? (int) $args[0] : 0;
	if ( 'mrn_edit_global_content' === $cap || ( 'edit_user' === $cap && $target_id === $user_id ) ) {
		return $required;
	}
	if ( ! in_array( $cap, array( 'edit_user', 'promote_user' ), true ) || ! mrn_editor_is_delegated_target( $target_id ) || $target_id === $user_id ) {
		$required[] = 'do_not_allow';
	}

	return $required;
}
add_filter( 'map_meta_cap', 'mrn_editor_map_capabilities', PHP_INT_MAX, 4 );

/**
 * Keep managed accounts within approved capabilities, even after an AME menu
 * override or a direct capability grant. Shared form access is site opt-in.
 *
 * @param array   $allcaps Effective grants before this filter.
 * @param array   $caps    Primitive capabilities for the current check.
 * @param array   $args    Capability check arguments.
 * @param WP_User $user    Actor.
 * @return array
 */
function mrn_editor_filter_capabilities( $allcaps, $caps, $args, WP_User $user ) {
	if ( ! mrn_editor_is_managed( $user ) ) {
		return $allcaps;
	}

	$allowed = array_merge( mrn_editor_content_capabilities(), mrn_editor_optional_form_capabilities() );
	$allcaps = array_intersect_key( $allcaps, array_fill_keys( $allowed, true ) );

	if ( mrn_editor_can_delegate_users( $user ) ) {
		$allcaps['mrn_manage_navigation_menus'] = true;
		$allcaps['list_users']                  = true;
		$allcaps['edit_users']                  = true;
		$allcaps['promote_users']               = true;

		// Core can assign the site's default role when a request omits a role.
		if ( in_array( 'create_users', $caps, true ) ) {
			$allcaps['create_users'] = isset( mrn_editor_assignable_roles()[ get_option( 'default_role' ) ] );
		}
	}

	return $allcaps;
}
add_filter( 'user_has_cap', 'mrn_editor_filter_capabilities', PHP_INT_MAX, 4 );

/**
 * Restore native authorization for legacy Stack menu records on existing sites.
 *
 * AME owns the menu configuration. Use its storage API so custom menus and
 * computed capabilities stay in sync without touching unrelated settings.
 *
 * @return void
 */
function mrn_editor_update_ame_menu() {
	global $wp_menu_editor;

	if ( is_multisite() || wp_installing() || 1 === (int) get_option( 'mrn_editor_ame_menu_version' )
		|| ( ! is_admin() && ! ( defined( 'WP_CLI' ) && WP_CLI ) )
		|| ! is_callable( array( $wp_menu_editor, 'load_custom_menu' ) )
		|| ! is_callable( array( $wp_menu_editor, 'set_custom_menu' ) ) ) {
		return;
	}

	$menu = $wp_menu_editor->load_custom_menu( 'global' );
	if ( ! isset( $menu['tree'] ) || ! is_array( $menu['tree'] ) ) {
		return;
	}

	$before = $menu['tree'];
	foreach ( array( 'mrn-header-utility-message', 'mrn-business-information', 'mrn-404-page' ) as $page ) {
		if ( ( $menu['tree'][ $page ]['template_id'] ?? '' ) !== '>' . $page ) {
			continue;
		}
		// Remove the old permission snapshot and discover the native menu.
		if ( 'edit_theme_options' === ( $menu['tree'][ $page ]['defaults']['access_level'] ?? '' ) ) {
			unset( $menu['tree'][ $page ] );
		}
	}

	if ( 'wpforms-overview>wpforms-entries' === ( $menu['tree']['wpforms-entries']['template_id'] ?? '' ) ) {
		unset( $menu['tree']['wpforms-entries'] );
	}
	if ( '>wpforms-overview' === ( $menu['tree']['wpforms-overview']['template_id'] ?? '' )
		&& 'manage_options' === ( $menu['tree']['wpforms-overview']['defaults']['access_level'] ?? '' ) ) {
		unset( $menu['tree']['wpforms-overview'] );
	}

	if ( is_array( $menu['tree']['plugins.php']['items'] ?? null ) ) {
		$menu['tree']['plugins.php']['items'] = array_values(
			array_filter(
				$menu['tree']['plugins.php']['items'],
				static function ( $item ) {
					return '>wpforms-overview' !== ( $item['template_id'] ?? '' )
						|| 'manage_options' !== ( $item['defaults']['access_level'] ?? '' );
				}
			)
		);
	}

	if ( $before === $menu['tree'] || $wp_menu_editor->set_custom_menu( $menu, 'global' ) ) {
		update_option( 'mrn_editor_ame_menu_version', 1 );
	}
}
add_action( 'init', 'mrn_editor_update_ame_menu', 20 );
