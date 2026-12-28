# MRN MainWP Child Maintenance

This MU component carries the signed MainWP update guard, exact package and
version checks, native checkpoint observer, legacy backup labels, and opt-in
WPForms testing. It uses the existing Child dispatch hooks, operation ledger
and protected observer enrollment. It has no backup-policy scheduler.

Install the component directory and its root MU loader together. Confirm they
load before removing the legacy backup-policy MU on a qualified site. A site
with the old policy MU and the new loader continues to use its existing
maintenance classes until the policy MU upgrades. With both new components
installed the shared classes load once. The older PHP include paths remain
available for scripts that already use them.

Keep UpdraftPlus installed for emergency local backups, downloads and restores.
Follow the separate policy decision for routine settings, the rollback of a
manual-only transition, and the legacy MU's eventual removal. The native
observer is opt-in and needs an exact, separately qualified target and
protected credentials. Legacy remote receipts and the Kinsta proof continue to
use their existing independent guards.
