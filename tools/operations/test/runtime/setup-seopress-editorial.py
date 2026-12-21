#!/usr/bin/env python3
"""Stage exact leased SEO fixtures into the existing isolated Child only."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

STAGE = 'authority'

def need(value):
    if not value:
        raise ValueError('SEOPRESS_FIXTURE_REFUSED')

def command(args, timeout=120, public_probe=False):
    if public_probe:
        need(STAGE == 'protected-http-helper-readability'
             and args[:4] == ['docker', 'exec', '--user', 'www-data']
             and len(args) == 10 and re.fullmatch(r'mrn-api-[0-9]+-[0-9]+-wp', args[4])
             and args[5:7] == ['php', '-r'])
    result = subprocess.run(args, capture_output=True, timeout=timeout)
    if public_probe and (result.returncode != 0 or result.stdout != b'PASS'):
        task_progress_probe_failure(result)
    need(result.returncode == 0 and len(result.stdout) <= 65536 and len(result.stderr) <= 65536)
    return result.stdout


def operational_router(router):
    """Extend only the exact frozen nonproduct router; never WordPress/profile bytes."""
    need(hashlib.sha256(router).hexdigest() == 'a4ec318acae97cdced00ab6a5d452a53aa2f1f896f380f92ea41556ccccbde9b')
    anchor = b"$root = realpath( $_SERVER['DOCUMENT_ROOT'] ?? '' );"
    need(router.count(anchor) == 1)
    need(router.count(b"require '/tmp/mrn-seopress-registration.php';\n") == 1)
    return router.replace(anchor, b"require '/tmp/mrn-seopress-operational.php';\n" + anchor)


def task_progress_bootstrap(helper_sha256):
    """Load one pinned fixture driver after WP APIs, before any requested backup."""
    need(re.fullmatch(r'[a-f0-9]{64}', helper_sha256))
    return ("<?php\nadd_action('plugins_loaded',static function(){"
            "$p='/tmp/mrn-seopress-native-task-progress.php';$s=lstat($p);"
            "if(!is_array($s)||!is_file($p)||is_link($p)||$s['uid']!==0||$s['nlink']!==1"
            "||($s['mode']&0777)!==0644||hash_file('sha256',$p)!=='" + helper_sha256 + "')"
            "throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_SOURCE_REFUSED');"
            "require_once $p;"
            "if(!class_exists('MRN_Seopress_Native_Task_Progress',false)"
            "||MRN_Seopress_Native_Task_Progress::install()!==true)"
            "throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_BOOTSTRAP_REFUSED');"
            "},PHP_INT_MAX);\n")



# Build only fixed-path fixture infrastructure; no WordPress boot or contents read.
def task_progress_private_root():
    """Initialize the existing root-owned mount, preserving its directory identity."""
    return """$p='/fixture-private';
$refuse=static function(){throw new RuntimeException('SEOPRESS_NATIVE_PRIVATE_ROOT_REFUSED');};
if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!function_exists('posix_geteuid')||posix_geteuid()!==0)$refuse();
clearstatcache(true,$p);$s=lstat($p);
if(!is_array($s)||is_link($p)||!is_dir($p)||($s['mode']&0170000)!==0040000||$s['uid']!==0||$s['gid']!==0||!in_array($s['mode']&07777,array(0755,0700),true))$refuse();
$entries=scandir($p);if(!is_array($entries)||count($entries)>4096)$refuse();$encoded=json_encode($entries);if(!is_string($encoded)||strlen($encoded)>65536)$refuse();
$keys=array('dev','ino','mode','nlink','uid','gid');$before=array_intersect_key($s,array_flip($keys));
if(($s['mode']&07777)!==0700&&!chmod($p,0700))$refuse();
clearstatcache(true,$p);$after=lstat($p);
if(!is_array($after)||is_link($p)||!is_dir($p)||$after['mode']!==(($s['mode']&~0777)|0700)||scandir($p)!==$entries)$refuse();
foreach(array('dev','ino','nlink','uid','gid')as$key)if($after[$key]!==$s[$key])$refuse();
echo json_encode(array('result'=>'PASS','before'=>$before,'after'=>array_intersect_key($after,array_flip($keys)),'entries_count'=>count($entries)-2,'entries_sha256'=>hash('sha256',$encoded),'mode_only_changed'=>true));"""



def task_progress_public_probe(probe):
    """Observe an original refusal in the same PHP process, then rethrow it."""
    return "try{" + probe + """}catch(Throwable $failure){
$entry=isset($i)&&is_int($i)&&in_array($i,array(0,1),true)?$i:null;
$known=$entry!==null&&isset($p)&&$p===array('/tmp/mrn-seopress-native-task-progress.php','/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php')[$entry];
$stat=$known&&isset($s)&&is_array($s);$regular=$stat&&($s['mode']&0170000)===0100000;$link=$known&&is_link($p);$readable=$known&&!$link&&is_readable($p);
$available=isset($argv)&&is_array($argv);$present=$available&&$entry!==null&&array_key_exists($entry+1,$argv);
$shape=$present&&is_string($argv[$entry+1])&&preg_match('/^[a-f0-9]{64}$/D',$argv[$entry+1])===1;
$custody=$stat&&$regular&&!$link&&$s['uid']===0&&$s['nlink']===1&&($s['mode']&0777)===0644&&$readable;
$matches=$custody&&$shape?hash_file('sha256',$p)===$argv[$entry+1]:null;
$operand='unknown';
if(!$known)$operand='unknown';elseif(!$stat)$operand='stat';elseif($link)$operand='symlink';elseif(!$regular)$operand='file-type';
elseif($s['uid']!==0)$operand='owner';elseif($s['nlink']!==1)$operand='link-count';elseif(($s['mode']&0777)!==0644)$operand='mode';
elseif(!$readable)$operand='readability';elseif(!$present)$operand='argument-missing';elseif(!$shape)$operand='argument-shape';elseif($matches===false)$operand='source-hash';
$facts=array('file'=>$entry===0?'helper':($entry===1?'bootstrap':'unknown'),'failed_operand'=>$operand,
'exception_class'=>in_array(get_class($failure),array('RuntimeException','TypeError','Error'),true)?get_class($failure):'withheld',
'euid'=>function_exists('posix_geteuid')?posix_geteuid():null,'stat_available'=>$stat,'regular_file'=>$regular,'symlink'=>$link,'readable'=>$readable,
'uid'=>$stat?$s['uid']:null,'gid'=>$stat?$s['gid']:null,'mode'=>$stat?$s['mode']:null,'nlink'=>$stat?$s['nlink']:null,
'hash_matches'=>$matches,'argc'=>$available?count($argv):null,'argument_present'=>$present,'argument_sha256_shape'=>$shape,
'register_argc_argv_enabled'=>in_array(strtolower(trim((string)ini_get('register_argc_argv'))),array('1','on','yes','true'),true));
echo "\\nMRN_SEOPRESS_PUBLIC_PROBE_DIAGNOSTIC=".json_encode($facts)."\\n";throw $failure;}"""


def task_progress_probe_failure(result):
    """Only closed metadata from the single fixed www-data probe may escape."""
    marker = b'MRN_SEOPRESS_PUBLIC_PROBE_DIAGNOSTIC='
    witness = None
    keys = {'file', 'failed_operand', 'exception_class', 'euid', 'stat_available', 'regular_file', 'symlink', 'readable',
            'uid', 'gid', 'mode', 'nlink', 'hash_matches', 'argc', 'argument_present', 'argument_sha256_shape', 'register_argc_argv_enabled'}
    lines = [line[len(marker):] for line in result.stdout.splitlines() if line.startswith(marker)] if len(result.stdout) <= 65536 else []
    if len(lines) == 1 and len(lines[0]) <= 4096:
        try:
            value = json.loads(lines[0])
            need(isinstance(value, dict) and set(value) == keys
                 and value['file'] in ['helper', 'bootstrap', 'unknown']
                 and value['failed_operand'] in ['unknown', 'stat', 'file-type', 'symlink', 'owner', 'link-count', 'mode', 'readability', 'argument-missing', 'argument-shape', 'source-hash']
                 and value['exception_class'] in ['RuntimeException', 'TypeError', 'Error', 'withheld']
                 and all(type(value[key]) is bool for key in ['stat_available', 'regular_file', 'symlink', 'readable', 'argument_present', 'argument_sha256_shape', 'register_argc_argv_enabled'])
                 and all(value[key] is None or type(value[key]) is int and 0 <= value[key] <= 4294967295 for key in ['euid', 'uid', 'gid', 'mode', 'nlink'])
                 and (value['argc'] is None or type(value['argc']) is int and 0 <= value['argc'] <= 128)
                 and (value['hash_matches'] is None or type(value['hash_matches']) is bool))
            witness = value
        except (ValueError, TypeError, KeyError):
            pass
    classifications = []
    for label, literal in [('php-parse-error', b'PHP Parse error:'), ('php-fatal-error', b'PHP Fatal error:'),
                           ('undefined-argv', b'Undefined variable $argv'),
                           ('custody-refusal', b'SEOPRESS_NATIVE_TASK_PROGRESS_CUSTODY_REFUSED')]:
        if literal in result.stderr or literal in result.stdout:
            classifications.append(label)
    code = result.returncode
    need(type(code) is int and -255 <= code <= 255)
    print(json.dumps({'seopress_task_progress_probe_refused': {
        'stage': 'protected-http-helper-readability', 'exit_code': code,
        'stdout_bytes': len(result.stdout), 'stderr_bytes': len(result.stderr),
        'stdout_sha256': hashlib.sha256(result.stdout).hexdigest() if len(result.stdout) <= 65536 else None,
        'stderr_sha256': hashlib.sha256(result.stderr).hexdigest() if len(result.stderr) <= 65536 else None,
        'classifications': classifications, 'witness': witness}}), file=sys.stderr)



def task_progress_public_copy(path, sha256, source_uid, source_gid):
    """Root only an exact pinned public fixture copy, with non-following calls."""
    need(path in ['/tmp/mrn-seopress-native-task-progress.php',
                  '/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php']
         and re.fullmatch(r'[a-f0-9]{64}', sha256)
         and type(source_uid) is int and 0 <= source_uid <= 4294967295
         and type(source_gid) is int and 0 <= source_gid <= 4294967295)
    name = 'helper' if path.startswith('/tmp/') else 'bootstrap'
    return ("$p='" + path + "';$expected='" + sha256 + "';$source_uid=" + str(source_uid)
            + ";$source_gid=" + str(source_gid) + ";$name='" + name + "';" + """
$root_uid=0;$root_gid=0;
$refuse=static function(){throw new RuntimeException('SEOPRESS_NATIVE_PUBLIC_COPY_REFUSED');};
if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!function_exists('posix_geteuid')||posix_geteuid()!==0||!function_exists('posix_getegid')||posix_getegid()!==0||!function_exists('lchown')||!function_exists('lchgrp'))$refuse();
clearstatcache(true,$p);$s=lstat($p);
if(!is_array($s)||is_link($p)||($s['mode']&0170000)!==0100000||$s['nlink']!==1||($s['mode']&07777)!==0644
||!(($s['uid']===$root_uid&&$s['gid']===$root_gid)||($s['uid']===$source_uid&&$s['gid']===$source_gid))||hash_file('sha256',$p)!==$expected)$refuse();
$keys=array('dev','ino','mode','nlink','uid','gid');$before=array_intersect_key($s,array_flip($keys));
if(($s['uid']!==$root_uid&&!lchown($p,$root_uid))||($s['gid']!==$root_gid&&!lchgrp($p,$root_gid)))$refuse();
clearstatcache(true,$p);$after=lstat($p);
if(!is_array($after)||is_link($p)||($after['mode']&0170000)!==0100000||$after['uid']!==$root_uid||$after['gid']!==$root_gid)$refuse();
foreach(array('dev','ino','mode','nlink')as$key)if($after[$key]!==$s[$key])$refuse();
if(hash_file('sha256',$p)!==$expected)$refuse();
echo json_encode(array('result'=>'PASS','file'=>$name,'before'=>$before,'after'=>array_intersect_key($after,array_flip($keys)),
'source_sha256'=>$expected,'actor_uid'=>posix_geteuid(),'actor_gid'=>posix_getegid(),'ownership_only_changed'=>true));""")


def initialize_task_progress_copy(run, container, path, sha256, role):
    """The three existing copies are the entire ownership-initialization scope."""
    need(role in ['http-helper', 'cli-helper', 'shared-bootstrap']
         and path == ('/tmp/mrn-seopress-native-task-progress.php' if role.endswith('helper')
                      else '/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php'))
    source_uid, source_gid = os.getuid(), os.getgid()
    result = json.loads(run('protected-' + role + '-owner-initialize',
                            ['docker', 'exec', '--user', '0:0', container, 'php', '-r',
                             task_progress_public_copy(path, sha256, source_uid, source_gid)]))
    need(isinstance(result, dict) and set(result) == {'result', 'file', 'before', 'after', 'source_sha256', 'actor_uid', 'actor_gid', 'ownership_only_changed'}
         and result['result'] == 'PASS' and result['ownership_only_changed'] is True
         and type(result['actor_uid']) is int and result['actor_uid'] == 0
         and type(result['actor_gid']) is int and result['actor_gid'] == 0
         and result['source_sha256'] == sha256 and result['file'] == ('helper' if role.endswith('helper') else 'bootstrap'))
    for state in ['before', 'after']:
        need(isinstance(result[state], dict) and set(result[state]) == {'dev', 'ino', 'mode', 'nlink', 'uid', 'gid'}
             and all(type(value) is int and value >= 0 for value in result[state].values())
             and result[state]['mode'] == 0o100644 and result[state]['nlink'] == 1)
    need((result['before']['uid'], result['before']['gid']) in [(0, 0), (source_uid, source_gid)]
         and result['after']['uid'] == 0 and result['after']['gid'] == 0
         and all(result['before'][key] == result['after'][key] for key in ['dev', 'ino', 'mode', 'nlink']))
    print(json.dumps({'seopress_public_copy_initialized': {'role': role, **result}}))


def stage_task_progress(base, private, dashboard_http, dashboard_cli):
    """Stage only fixture infrastructure; never Child/profile/product sources."""
    def run(stage, args):
        global STAGE
        STAGE = stage
        return command(args, public_probe=True) if stage == 'protected-http-helper-readability' else command(args)

    initialized = json.loads(run('protected-private-root-initialize',
                                 ['docker', 'exec', '--user', '0:0', dashboard_cli, 'php', '-r', task_progress_private_root()]))
    need(isinstance(initialized, dict) and set(initialized) == {'result', 'before', 'after', 'entries_count', 'entries_sha256', 'mode_only_changed'}
         and initialized['result'] == 'PASS' and initialized['mode_only_changed'] is True
         and type(initialized['entries_count']) is int and 0 <= initialized['entries_count'] <= 4094
         and re.fullmatch(r'[a-f0-9]{64}', initialized['entries_sha256']))
    for state in ['before', 'after']:
        need(isinstance(initialized[state], dict) and set(initialized[state]) == {'dev', 'ino', 'mode', 'nlink', 'uid', 'gid'}
             and all(type(value) is int and value >= 0 for value in initialized[state].values())
             and initialized[state]['uid'] == 0 and initialized[state]['gid'] == 0)
    need(initialized['before']['mode'] in [0o40755, 0o40700] and initialized['after']['mode'] == 0o40700
         and all(initialized['before'][key] == initialized['after'][key] for key in ['dev', 'ino', 'nlink', 'uid', 'gid']))
    print(json.dumps({'seopress_private_root_initialized': initialized}))
    source = base / 'seopress-native-task-progress.php'
    helper_sha256 = hashlib.sha256(source.read_bytes()).hexdigest()
    name = '/tmp/mrn-seopress-native-task-progress.php'
    for role, container in [('http', dashboard_http), ('cli', dashboard_cli)]:
        run('protected-' + role + '-helper-copy', ['docker', 'cp', str(source), container + ':' + name])
        run('protected-' + role + '-helper-mode', ['docker', 'exec', container, 'chmod', '644', name])
        need(run('protected-' + role + '-helper-hash', ['docker', 'exec', container, 'sha256sum', name]).decode().split()[0] == helper_sha256)
        initialize_task_progress_copy(run, container, name, helper_sha256, role + '-helper')
    driver_bootstrap = private / 'task-progress-bootstrap.php'
    driver_bootstrap.write_text(task_progress_bootstrap(helper_sha256))
    name = '/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php'
    bootstrap_sha256 = hashlib.sha256(driver_bootstrap.read_bytes()).hexdigest()
    run('protected-http-bootstrap-copy', ['docker', 'cp', str(driver_bootstrap), dashboard_http + ':' + name])
    for role, container in [('http', dashboard_http), ('cli', dashboard_cli)]:
        run('protected-' + role + '-bootstrap-mode', ['docker', 'exec', container, 'chmod', '644', name])
        need(run('protected-' + role + '-bootstrap-hash', ['docker', 'exec', container, 'sha256sum', name]).decode().split()[0] == bootstrap_sha256)
    initialize_task_progress_copy(run, dashboard_http, name, bootstrap_sha256, 'shared-bootstrap')
    # Each container has its own /tmp; prove both independent fixed copies and
    # the shared public bootstrap from the actual web/CLI execution identities.
    probe = "$paths=array('/tmp/mrn-seopress-native-task-progress.php','/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php');foreach($paths as$i=>$p){$s=lstat($p);if(!is_array($s)||!is_file($p)||is_link($p)||$s['uid']!==0||$s['nlink']!==1||($s['mode']&0777)!==0644||!is_readable($p)||hash_file('sha256',$p)!==$argv[$i+1])throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_CUSTODY_REFUSED');}echo 'PASS';"
    need(run('protected-http-helper-readability', ['docker', 'exec', '--user', 'www-data', dashboard_http, 'php', '-r', task_progress_public_probe(probe), helper_sha256, bootstrap_sha256]) == b'PASS')
    private_probe = "if(function_exists('posix_geteuid')&&posix_geteuid()!==0)throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_CUSTODY_REFUSED');$s=lstat('/fixture-private');if(!is_array($s)||!is_dir('/fixture-private')||is_link('/fixture-private')||$s['uid']!==0||($s['mode']&0777)!==0700)throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_CUSTODY_REFUSED');"
    need(run('protected-cli-private-readability', ['docker', 'exec', '--user', '0:0', dashboard_cli, 'php', '-r', private_probe + probe, helper_sha256, bootstrap_sha256]) == b'PASS')


def main():
    global STAGE
    need(len(sys.argv) == 5)
    directory, child_http, child_cli, candidate = sys.argv[1:]
    env = os.environ
    need(env.get('GITHUB_ACTIONS') == 'true' and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
         and env.get('GITHUB_REPOSITORY') == 'mrnwebdesigns/MRN'
         and env.get('GITHUB_REF') == 'refs/heads/codex/enhanced-mcp-workflows'
         and env.get('MRN_DISPOSABLE_EDITORIAL_SEOPRESS') == '1'
         and env.get('MRN_DISPOSABLE_CONTENT_SSH', '0') == '0'
         and env.get('MRN_DISPOSABLE_EDITORIAL_ACF', '0') == '0')
    need(os.environ.get('MRN_EDITORIAL_PREVIEW_ONLY') == '1'
         or os.environ.get('MRN_DISPOSABLE_PROTECTED_QA') == '1')
    need(re.fullmatch(r'mrn-api-[0-9]+-[0-9]+-child-wp', child_http)
         and child_cli == child_http[:-2] + 'cli')
    directory = Path(directory).resolve(strict=True)
    need(directory.is_dir() and directory.stat().st_uid == os.getuid()
         and directory.stat().st_mode & 0o077 == 0)
    candidate = Path(candidate).resolve(strict=True)
    need(command(['git', '-C', str(candidate), 'rev-parse', 'HEAD']).decode().strip()
         == 'db210b66b13bdd708e75258431f2f0dcf22d6441')
    need(not command(['git', '-C', str(candidate), 'status', '--porcelain', '--untracked-files=no']).strip())
    base = Path(__file__).resolve().parent
    spec = importlib.util.spec_from_file_location('seopress_private_custody', base / 'stage-seopress-private-fixtures.py')
    custody = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(custody)
    with tempfile.TemporaryDirectory(prefix='seopress-private-', dir=directory) as private:
        private = Path(private)
        for key, slug in [('free', 'wp-seopress'), ('pro', 'wp-seopress-pro')]:
            STAGE = 'private-' + key + '-integrity'
            archive = Path(env['MRN_DISPOSABLE_SEOPRESS_' + key.upper() + '_ARCHIVE'])
            custody.validate(archive, custody.ASSETS[key])
            with zipfile.ZipFile(archive) as package:
                package.extractall(private)
            root = private / slug
            need(root.is_dir() and not root.is_symlink())
            for path in root.rglob('*'):
                need(not path.is_symlink())
                path.chmod(0o755 if path.is_dir() else 0o644)
            root.chmod(0o755)
            STAGE = 'private-' + key + '-owned-child-copy'
            command(['docker', 'cp', str(root), child_http + ':/var/www/html/wp-content/plugins/' + slug])
        STAGE = 'real-plugin-activation'
        command(['docker', 'exec', child_cli, 'wp', '--allow-root', 'plugin', 'activate', 'wp-seopress', 'wp-seopress-pro'])
        STAGE = 'prebaseline-public-state-and-sentinels'
        command(['docker', 'cp', str(base / 'seopress-editorial-child.php'), child_cli + ':/tmp/mrn-seopress-editorial-child.php'])
        command(['docker', 'exec', '-e', 'MRN_SEOPRESS_NATIVE_BACKUP_SCHEMA=' + ('0' if env.get('MRN_EDITORIAL_PREVIEW_ONLY') == '1' else '1'), child_cli, 'wp', '--allow-root', 'eval', "require '/tmp/mrn-seopress-editorial-child.php';"])
        for name, source in [('mrn-seopress-helper.php', 'child/content-seopress-compat.php'),
                             ('mrn-seopress-posts.php', 'child/content-posts.php'),
                             ('mrn-content-parity.php', 'child/content-parity.php')]:
            STAGE = 'exact-runtime-fixture-source'
            path = candidate / source
            need(path.read_bytes() == command(['git', '-C', str(candidate), 'show', 'HEAD:' + source]))
            command(['docker', 'cp', str(path), child_http + ':/tmp/' + name])
            command(['docker', 'exec', child_http, 'chmod', '644', '/tmp/' + name])
        dashboard_cli = child_http[:-len('-child-wp')] + '-cli'
        dashboard_http = child_http[:-len('-child-wp')] + '-wp'
        if env.get('MRN_EDITORIAL_PREVIEW_ONLY') != '1':
            STAGE = 'protected-task-progress-bootstrap'
            stage_task_progress(base, private, dashboard_http, dashboard_cli)
        STAGE = 'operational-observer-custody'
        uid = command(['docker', 'exec', child_http, 'id', '-u', 'www-data']).decode().strip()
        gid = command(['docker', 'exec', child_http, 'id', '-g', 'www-data']).decode().strip()
        need(uid.isdigit() and gid.isdigit() and uid != '0'
             and command(['docker', 'exec', dashboard_http, 'id', '-u', 'www-data']).decode().strip() == uid)
        bootstrap = "$d='/fixture-control/seopress-operations';if(file_exists($d)||is_link($d)||!mkdir($d,0700)||!chown($d,(int)$argv[1])||!chgrp($d,(int)$argv[2]))throw new RuntimeException('Owned observer directory');foreach(['child','dashboard','child-query']as$r){$p=$d.'/'.$r.'.jsonl';$f=fopen($p,'x+b');if(!$f||!chmod($p,0600)||!chown($p,(int)$argv[1])||!chgrp($p,(int)$argv[2]))throw new RuntimeException('Owned observer journal');fclose($f);}"
        command(['docker', 'exec', child_http, 'php', '-r', bootstrap, uid, gid])
        for container in [child_http, child_cli, dashboard_http, dashboard_cli]:
            command(['docker', 'cp', str(base / 'class-mrn-seopress-operational-observer.php'), container + ':/tmp/mrn-seopress-operational.php'])
            command(['docker', 'exec', container, 'chmod', '644', '/tmp/mrn-seopress-operational.php'])
            need(command(['docker', 'exec', container, 'sha256sum', '/tmp/mrn-seopress-operational.php']).decode().split()[0]
                 == hashlib.sha256((base / 'class-mrn-seopress-operational-observer.php').read_bytes()).hexdigest())
        router = command(['docker', 'exec', child_http, 'cat', '/tmp/mrn-editorial-router.php'])
        path = private / 'observer-router.php'
        path.write_bytes(operational_router(router))
        command(['docker', 'cp', str(path), child_http + ':/tmp/mrn-editorial-router.php'])
        command(['docker', 'exec', child_http, 'chmod', '644', '/tmp/mrn-editorial-router.php'])
        path = private / 'observer-dashboard.php'
        path.write_text("<?php require '/tmp/mrn-seopress-operational.php';\n")
        command(['docker', 'cp', str(path), dashboard_http + ':/var/www/html/wp-content/mu-plugins/mrn-class-mrn-seopress-operational-observer.php'])
        command(['docker', 'exec', dashboard_http, 'chmod', '644', '/var/www/html/wp-content/mu-plugins/mrn-class-mrn-seopress-operational-observer.php'])
        for container in [child_http, dashboard_cli]:
            command(['docker', 'cp', str(base / 'seopress-recovery-observer.php'), container + ':/tmp/mrn-seopress-recovery-observer.php'])
            command(['docker', 'exec', container, 'chmod', '644', '/tmp/mrn-seopress-recovery-observer.php'])
        for container in [child_http, child_cli]:
            command(['docker', 'cp', str(base / 'seopress-native-preflight.php'), container + ':/tmp/mrn-seopress-preflight.php'])
            command(['docker', 'exec', container, 'chmod', '644', '/tmp/mrn-seopress-preflight.php'])
        command(['docker', 'cp', child_cli + ':/fixture-private/seopress-baseline.json', str(directory / 'seopress-baseline.json')])
        (directory / 'seopress-baseline.json').chmod(0o600)
    print(json.dumps({'seopress_fixture_stage': {'result': 'PASS', 'version': '10.3',
                     'source_commit': 'db210b66b13bdd708e75258431f2f0dcf22d6441',
                     'public_indexing_enabled': False, 'mainwp_logging_enabled': False,
                     'production_modified': False}}))

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(json.dumps({'seopress_fixture_refused': {'stage': STAGE, 'class': type(error).__name__}}), file=sys.stderr)
        raise SystemExit(1)
