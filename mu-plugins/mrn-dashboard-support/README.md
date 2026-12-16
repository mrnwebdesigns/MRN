# MRN Dashboard Support

Standalone plugin migrated from mu-plugins. Provides the support widget and the admin-only Notifications Center.

## Version
- 1.3.2

## Files
- `mrn-dashboard-support.php`
- `mrn-logo.png`

When the local Editor Lockdown pilot is enabled on an eligible Classic Editor
screen, notices remain in context with their original links and controls.
Notifications Center capture continues unchanged elsewhere. This exception
uses the existing editor screen predicate and introduces no provider registry
or persistent configuration.

The W6 local candidate presents capability-gated content tasks and the existing Notifications Center unread/attention state in the native support widget. Site details and the original launch-date/support controls remain in an accessible disclosure. Other dashboard widgets keep their own internal interfaces. Native menu and notification configuration is unchanged.

## Consolidated pilot (1.3.3)

Preserves the complete archived pilot on current main for review in
`codex/admin-theme-20261209`. This version identifies reconciled source only;
release and Fleet gates remain closed. See
[consolidation record](../../docs/admin-theme-consolidation.md).
