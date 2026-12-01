# MRN Public Security Hardening

Shared MU plugin for public-facing security hardening on normal MRN brochure and client sites.

## Features

- Redirects public author archives to the site home URL by default.
- Adds a noindex fallback for author archives when redirects are disabled.
- Removes `author_name` and `author_url` from oEmbed responses.
- Returns early REST `rest_forbidden` responses for unauthenticated write requests to known admin-only scanner-noise routes.
- Serves `/.well-known/security.txt` from WordPress/plugin logic.
- Protects the stack-owned `/uptimerobot-check/` health page with `noindex`, `nofollow`, `noarchive`, an `X-Robots-Tag` response header, a `robots.txt` disallow rule in the first wildcard crawler block for Cloudflare compatibility, and core sitemap exclusion.
- Adds configurable login URL protection with a site-specific slug that defaults to `site-login`.
- Supports opt-in REST authentication with per-route public exceptions and a maximum lifetime for new administrator sessions.
- Adds a native WordPress `Advanced > Public Security` admin menu with status and per-site settings.

## Admin Status Page

The status page shows the current filtered state for:

- plugin/version loading
- author archive redirect and noindex fallback
- oEmbed author field stripping
- guarded REST routes, methods, and allowed capabilities
- generated `security.txt` fields
- UptimeRobot check-page slug and page presence
- the current login URL path and saved slug source

It also includes a copy button for the per-site rollout prompt, a Login URL section, and the REST Access and Sessions settings.

The MU plugin registers the native WordPress `Advanced` top-level menu and its `Public Security` submenu. Both entries open the stable `admin.php?page=mrn-public-security-hardening` route, with no generated menu slug required. Once Admin Menu Editor has finalized the menu, the plugin preserves its visibility, access, labels, and placement decisions instead of recreating hidden entries. Without AME's completed replacement, the late `submenu_file` filter retains the native-menu compatibility behavior. Page and save-handler capability checks remain in place; cosmetic hiding does not change authorization.

## Login URL Protection

The plugin adds a site-specific login URL setting at `Advanced > Public Security`.

- The default slug is `site-login` when no option has been saved.
- The saved option is `mrn_public_security_login_slug`.
- A bootstrap filter, `mrn_public_security_login_slug_default`, can override the default per site during runtime bootstrap.
- Only one path segment is allowed.
- Valid slugs use lowercase letters, numbers, and hyphens only.
- Rejected values include `wp-login`, `wp-admin`, `admin`, `login`, empty values, slashes, query strings, spaces, and other reserved WordPress paths.
- The setting also refuses slugs that conflict with an existing page, post, rewrite rule, or known endpoint.
- WordPress-generated login, logout, lost password, reset password, and registration URLs are rewritten to the configured slug where the core flow supports it.
- Bare `/wp-login.php` requests receive a non-redirecting 404 response instead of a redirect that would expose the custom path.
- If a known login-URL plugin is active, this feature automatically disables itself: it does not rewrite URLs, serve the custom route, or block `/wp-login.php`. The competing plugin is never silently deactivated.
- The Public Security page identifies the detected competing plugin and instructs an administrator to deactivate it before enabling this feature. Additional integrations can be registered with the `mrn_public_security_login_conflict_plugins` filter.

The login URL setting is defense-in-depth, not a replacement for rate limiting, MFA, Cloudflare WAF rules, or Wordfence. Cloudflare should rate-limit the configured login path, and Wordfence should provide brute-force protection when Cloudflare is unavailable.

### Recovery

If the slug is malformed or needs to be reset during an incident, run:

```bash
wp mrn public-security reset-login-slug
```

That command restores the default `site-login` slug safely. The UI also falls back to the default if the stored value is malformed, so an administrator cannot permanently lock the site by saving an invalid option.

### Compatibility Notes

- The login slug is site-specific and stored per site, so different environments can use different values.
- The plugin preserves WordPress login confirmations, password reset flows, and supported admin reauth flows.
- Multisite signup and other unrelated core endpoints are left alone unless the core flow generates a login URL that needs rewriting.
- The custom login route loads the normal WordPress login screen; it does not replace core authentication.
- Since `0.4.2`, core's relative login redirects are normalized to the absolute custom login URL, including paths expanded by `wp_safe_redirect()`. This fixes lost-password and registration confirmations for root and subdirectory installs. Encoded query arguments and fragments are preserved. Repair is limited to local login paths during custom-route requests; unrelated destinations and competing login plugins retain their behavior.
- The custom route adds a main landmark to the existing core login container when WordPress HTML processing is available. Existing landmarks and explicit container roles are preserved; markup structure, styling and form data are unchanged. Integrations may disable this with `mrn_public_security_login_landmark_enabled`.
- Supported conflict detections include WPS Hide Login, Change WP Admin Login, Rename wp-login.php, Hide My WP, and WP Hide & Security Enhancer. Sites using another login URL plugin should add its plugin file and label through `mrn_public_security_login_conflict_plugins`.

## Default REST Guarded Routes

- `/smartcrawl/v1/instant-indexing`
- `/wpmudev-dashboard/v1/plugins/action`

The REST guard runs on `rest_authentication_errors` so it can return a `401` before route required-parameter validation runs. Users with `manage_options` or `manage_network_options` are allowed through.

## REST Access and Sessions

Sites can enable each control under **Advanced → Public Security → REST Access and Sessions**. Both are off by default.

- **Require REST authentication** returns HTTP 401 on anonymous HTTP REST requests by default. Enter public exceptions as one `METHOD /route` per line. A route ending in `/*` matches its subroutes. For example, `GET /wp/v2/types` permits reads and `HEAD` on that route. Use explicit exceptions for public forms and integrations. WordPress authentication, endpoint permissions, and the separate admin-only REST guard continue to apply.
- **Administrator session limit** caps the lifetime of new browser sessions for accounts with `manage_options` or `manage_network_options`. A value of `0` uses the site's existing session policy. The cap takes effect on the next login and applies even when Remember Me is selected. Application Passwords keep their normal lifecycle.

Before replacing another security plugin, verify the real public routes and methods and exclude protected REST responses from host or edge caching. Test the site’s forms, admin login, password reset, and management integrations with both anonymous and authenticated requests. Verify that the intended administrator session limit takes effect on a fresh login. The firewall stays with Wordfence or the hosting provider.

Site code can override `rest_auth_required`, `rest_public_rules`, and `admin_session_minutes` through the `mrn_public_security_access_policy` filter. The option of the same name stores the values entered by the site administrator.

## QA Engine

Run plugin-scoped QA from this directory or with an explicit project root:

```bash
mrn-qa run --project-root /Users/khofmeyer/Development/MRN/mu-plugins/mrn-public-security-hardening
```

The committed `.mrn-qa.env`, `stack.lock`, `STACK_BASELINE.md`, `phpcs.xml.dist`, `phpstan.neon.dist`, and Semgrep config make this shared MU plugin scannable as a standalone security plugin while keeping browser/runtime checks tied to explicit site QA.

### Complete regression suite

Run `php tests/login-url-regression.php` for the existing URL, route protection,
configuration, conflict and admin-menu checks, plus redirect query preservation.

Run `python3 tests/login-http-regression.py --wp-source <clean-wordpress-core>
--database-config <private-test-database.json>` for actual WordPress HTTP flows.
The core source must include the `twentytwentyfive` theme. The private JSON file
supplies `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and `DB_HOST`; use a dedicated,
disposable database named `mrn_login_test_*` on `127.0.0.1`. Never supply a client
database. Each case removes its database tables and temporary files afterward.

The HTTP suite exercises root, subdirectory, and split `home`/`siteurl` installs
with different login slugs. It covers lost-password POST and confirmation,
captured reset email and link, `rp` and `resetpass`, login, logout, registration,
administrative reauthentication, explicit return destinations and the blocked
default endpoint. It also runs `tests/login-landmark-regression.php` through real WordPress and checks the rendered login and confirmation landmarks. Mail transport is intercepted; no external message is sent.
`--expect-bug` proves the original complete reset-to-404 chain on an old source
checkout (or use `--plugin-source <baseline.php>`). `--mrn-qa-report <report.md>` runs full component MRN QA with browser,
API, accessibility and performance checks against the disposable root runtime.
Add `--qa-mode release` after committing the source for the clean release gate.

## Filters

### Admin Page

- `mrn_public_security_admin_capability`
- `mrn_public_security_admin_page_title`
- `mrn_public_security_admin_top_level_menu_title`
- `mrn_public_security_admin_menu_title`

```php
add_filter( 'mrn_public_security_admin_top_level_menu_title', function () {
	return 'Advanced';
} );
```

### Author Archives

- `mrn_public_security_author_archive_redirect_enabled`
- `mrn_public_security_author_archive_redirect_target`
- `mrn_public_security_author_archive_redirect_status`
- `mrn_public_security_author_archive_noindex_enabled`

```php
add_filter( 'mrn_public_security_author_archive_redirect_enabled', '__return_false' );

add_filter(
	'mrn_public_security_author_archive_redirect_target',
	function () {
		return home_url( '/about/' );
	}
);
```

### oEmbed

- `mrn_public_security_oembed_strip_author_enabled`

```php
add_filter( 'mrn_public_security_oembed_strip_author_enabled', '__return_false' );
```

### REST Guard

- `mrn_public_security_rest_guard_enabled`
- `mrn_public_security_guarded_rest_routes`
- `mrn_public_security_guarded_rest_methods`
- `mrn_public_security_guarded_rest_capabilities`
- `mrn_public_security_rest_guard_error_message`

```php
	add_filter(
		'mrn_public_security_guarded_rest_routes',
		function ( $routes ) {
			$routes[] = '/vendor/v1/admin-only-action';
			return $routes;
		}
	);
```

### Login URL

- `mrn_public_security_login_slug_default`
- `mrn_public_security_login_landmark_enabled`
- `mrn_public_security_allowed_legacy_login_actions`
- `mrn_public_security_log_login_slug_changes`

```php
add_filter(
	'mrn_public_security_login_slug_default',
	function () {
		return 'client-login';
	}
);
```

### security.txt

- `mrn_public_security_security_txt_enabled`
- `mrn_public_security_security_txt_contact_email`
- `mrn_public_security_security_txt_contact`
- `mrn_public_security_security_txt_expires`
- `mrn_public_security_security_txt_canonical`
- `mrn_public_security_security_txt_policy_url`
- `mrn_public_security_security_txt_default_policy_path`
- `mrn_public_security_security_txt_fields`
- `mrn_public_security_security_txt_content`

```php
add_filter(
	'mrn_public_security_security_txt_contact_email',
	function () {
		return 'security@example.org';
	}
);

add_filter(
	'mrn_public_security_security_txt_fields',
	function ( $fields ) {
		$fields['Preferred-Languages'] = 'en';
		return $fields;
	}
);
```

### UptimeRobot health check

- `mrn_public_security_uptime_robot_check_slug`

The default slug is `uptimerobot-check`. Stack bootstrap creates and publishes that page, and UptimeRobot monitors its permalink rather than the homepage.

## QA Checklist

- `php -l mrn-public-security-hardening.php` passes.
- `/.well-known/security.txt` returns `200` with `text/plain`.
- `/author/{username}/` redirects to `home_url( '/' )` by default.
- oEmbed response data does not include `author_name` or `author_url`.
- Unauthenticated `POST {}` requests to guarded REST routes return `401 rest_forbidden`, not a missing-parameter `400`.
- Authenticated administrators can still reach the guarded REST routes for normal plugin handling.
- `/uptimerobot-check/` returns an `X-Robots-Tag: noindex, nofollow, noarchive` header, is disallowed in `/robots.txt`, and is absent from the core page sitemap.
- `site-login` is the default login slug when no site-specific value is saved.
- Custom login URLs, logout URLs, lost password URLs, and registration URLs point at the configured slug.
- Bare `/wp-login.php` requests return a 404 without a redirect.
- `wp mrn public-security reset-login-slug` restores the default slug safely.
