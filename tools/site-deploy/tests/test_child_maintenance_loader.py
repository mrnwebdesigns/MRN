"""Guard independent MU loading and old/new coexistence without a web server."""

from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


REPO = Path(__file__).resolve().parents[3]
COMPONENT = 'mrn-mainwp-child-maintenance'
PHP = r"""<?php
define( 'ABSPATH', dirname( __FILE__ ) . '/' );
$callbacks = array();
function add_action( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
    $GLOBALS['callbacks'][$hook][] = $callback;
}
function add_filter( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
    add_action( $hook, $callback, $priority, $accepted_args );
}
require __DIR__ . '/mrn-mainwp-child-maintenance.php';
if ( isset( $callbacks['mainwp_child_extra_execution'] ) ) {
    exit( 1 ); // The legacy root loader must be able to finish first.
}
if ( 'older' === $argv[1] ) {
    class MRN_Updraft_MainWP_Maintenance {}
    class MRN_Form_Test {}
}
foreach ( $callbacks['muplugins_loaded'] as $load ) {
    $load();
    $load();
}
if ( ! class_exists( 'MRN_Updraft_MainWP_Maintenance', false )
    || ! class_exists( 'MRN_Form_Test', false )
    || class_exists( 'MRN_Updraft_MainWP_Policy', false ) ) {
    exit( 2 );
}
if ( 'older' === $argv[1] ) {
    exit( 1 === count( $callbacks ) ? 0 : 3 );
}
$expected = array(
    'mainwp_child_extra_execution' => array( 'MRN_Updraft_MainWP_Maintenance', 'dispatch' ),
    'updraft_backupnow_options' => array( 'MRN_MainWP_Backup_Label', 'options' ),
    'wpforms_process_before_form_data' => array( 'MRN_Form_Test', 'begin' ),
);
foreach ( $expected as $hook => $callable ) {
    if ( array( $callable ) !== ( $callbacks[$hook] ?? null ) ) {
        exit( 4 );
    }
}
"""


@unittest.skipUnless(shutil.which('php'), 'PHP CLI required')
class ChildMaintenanceLoader(unittest.TestCase):
    def test_standalone_and_older_policy_boot_order(self):
        with tempfile.TemporaryDirectory(prefix='mrn-child-loader-') as path:
            root = Path(path)
            shutil.copy2(REPO / 'stack/mu-plugins' / (COMPONENT + '.php'), root)
            shutil.copytree(REPO / 'mu-plugins' / COMPONENT, root / COMPONENT)
            check = root / 'verify.php'
            check.write_text(PHP)
            for mode in ('standalone', 'older'):
                with self.subTest(mode=mode):
                    result = subprocess.run(['php', str(check), mode], capture_output=True, text=True, timeout=10)
                    self.assertEqual(result.returncode, 0, result.stderr)
