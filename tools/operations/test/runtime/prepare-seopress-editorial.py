#!/usr/bin/env python3
"""Extend the existing current-provider composer only for the explicit SEO fixture."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

PROVIDER = '32cd685e1d50ae7edce98d553446499e9138e08c'
COMPOSER_SHA256 = '5621be1a086b26be3816c988d784071a14db171a2142cb89c6e4ed67f52eda19'


def need(value):
    if not value:
        raise ValueError('SEOPRESS_COMPOSER_REFUSED')


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args])


def verify_package(candidate, output):
    need(git(candidate, 'rev-parse', 'HEAD').decode().strip() == PROVIDER)
    packages = list(output.glob('*.zip'))
    need(len(packages) == 1)
    with zipfile.ZipFile(packages[0]) as archive:
        need(archive.testzip() is None)
        entries = [name for name in archive.namelist() if not name.endswith('/')]
        stamp_name = 'mrn-mainwp-operations-api/release-source.json'
        stamp = json.loads(archive.read(stamp_name))
        need(stamp['source_commit'] == PROVIDER and isinstance(stamp['files'], dict))
        need(set(entries) == {stamp_name} | {'mrn-mainwp-operations-api/' + name for name in stamp['files']})
        for name, expected in stamp['files'].items():
            need(not name.startswith('/') and '..' not in Path(name).parts)
            actual = archive.read('mrn-mainwp-operations-api/' + name)
            need(hashlib.sha256(actual).hexdigest() == expected
                 and actual == git(candidate, 'show', PROVIDER + ':' + name))
    print(json.dumps({'seopress_package_bytes': {'result': 'PASS', 'source_commit': PROVIDER,
                     'runtime_files': len(stamp['files']), 'zip_sha256': hashlib.sha256(packages[0].read_bytes()).hexdigest()}}))


def append_package_proof(source, build, proof):
    # The original redirect belongs to the packager, never the proof subprocess.
    command = build + ' > "$fixture_dir/provider-package.json"'
    need(source.count(command) == 1)
    return source.replace(command, command + proof)


CRON_CONFIG_ANCHORS = (('fixture', 'fixture_extra="define(\'WP_HOME\',\'https://wpcontrol.mrndev.io\');define(\'WP_SITEURL\',\'https://wpcontrol.mrndev.io\');define(\'WP_ENVIRONMENT_TYPE\',\'local\');"', 'docker run -d --name "$fixture_wp"'), ('child', '  child_extra="define(\'WP_HOME\',\'https://child.fixture.example.invalid\');define(\'WP_SITEURL\',\'https://child.fixture.example.invalid\');define(\'WP_ENVIRONMENT_TYPE\',\'local\');"', 'docker run -d --name "$fixture_child_wp"'))

def disable_fixture_cron(source):
    """Disable spawning before the two exact disposable web configurations exist."""
    need(isinstance(source, str) and 'DISABLE_WP_CRON' not in source)
    result = source
    for role, assignment, launch in CRON_CONFIG_ANCHORS:
        # Reject duplicate, moved or altered startup seams rather than patching
        # another execution path. Existing scheduled database data is untouched.
        need(result.splitlines().count(assignment) == 1
             and result.count(role + '_extra=') == 1
             and result.count(launch) == 1)
        position = result.index(assignment)
        need(position < result.index(launch) and assignment.endswith('"'))
        replacement = assignment[:-1] + "define('DISABLE_WP_CRON',true);" + '"'
        result = result.replace(assignment + '\n', replacement + '\n')
        need(result.splitlines().count(replacement) == 1
             and result.index(replacement) < result.index(launch))
    need(result.count("define('DISABLE_WP_CRON',true);") == 2)
    return result


REGISTRATION_UX_SOURCE_SHA256 = '0fdd6c437eda07281712846c554cb12b071d89b30d9a5d81815fedf352208596'
NATIVE_REGISTER_SHA256 = '8dfb75b268b47432bfaf6a75afd53250dacace6f327fa85fd3b64dce1a778b15'
REGISTRATION_FAILURE_ECHO = '    echo wp_json_encode(array(\'native_response_http\'=>$output[\'http_status\']??0,\'native_child_error_code\'=>preg_match(\'/^REG_ERROR[0-9]+$/D\',$output[\'child_error_code\']??\'\')?$output[\'child_error_code\']:\'none\'))."\\n";\n'
REGISTRATION_REFUSAL = "    throw new RuntimeException('Native registration failed; body and error details withheld');\n"
REGISTRATION_DIAGNOSTIC = '    echo wp_json_encode((static function($result,$output){\n        $type=static function($value){$name=gettype($value);return in_array($name,array(\'NULL\',\'array\',\'boolean\',\'double\',\'integer\',\'string\',\'object\',\'resource\',\'resource (closed)\'),true)?$name:\'withheld\';};\n        $shape=static function($value,$present)use($type){\n            $bounded=is_string($value)&&strlen($value)<=1048576;\n            $prefix=$bounded?ltrim(substr($value,0,4096)):\'\';\n            if($bounded){json_decode($value,true,32);$json=JSON_ERROR_NONE===json_last_error();}else{$json=false;}\n            return array(\'present\'=>$present,\'type\'=>$type($value),\'bounded\'=>$bounded,\'bytes\'=>$bounded?strlen($value):null,\'sha256\'=>$bounded?hash(\'sha256\',$value):null,\n                \'php_warning\'=>stripos($prefix,\'Warning:\')!==false||stripos($prefix,\'Fatal error:\')!==false||stripos($prefix,\'Parse error:\')!==false,\n                \'html\'=>stripos($prefix,\'<html\')!==false||stripos($prefix,\'<!doctype html\')!==false,\n                \'mainwp\'=>strpos($prefix,\'<mainwp>\')!==false,\n                \'serialized_prefix\'=>(bool)preg_match(\'/^(?:N;|[aObisdCRr]:)/D\',$prefix),\'valid_json\'=>$json);\n        };\n        $r=is_array($result)?$result:array();$out=is_array($output)?$output:array();\n        $error=$r[\'error\']??null;$bounded=is_string($error)&&strlen($error)<=8192;\n        $known=array(\'The site could not be saved to the Dashboard. Please try again.\'=>\'save_failed\',\n            \'Undefined error occurred. Please try again. For additional help, contact the MainWP Support.\'=>\'undefined_error\',\n            \'The site is already connected to your MainWP Dashboard\'=>\'already_connected\');\n        $codes=array(\'REG_ERROR1\',\'REG_ERROR2\',\'REG_ERROR3\',\'REG_ERROR4\',\'REG_ERROR5\',\'REG_ERROR6\',\'REG_ERROR7\',\'REG_ERROR8\',\'REG_ERROR9\',\'REG_ERROR10\');\n        $http=$out[\'http_status\']??0;$code=$out[\'child_error_code\']??null;$shapes=array();\n        foreach(array(\'response_body\',\'response_readable\',\'fetch_data\')as$key)$shapes[$key]=$shape($out[$key]??null,array_key_exists($key,$out));\n        $hash_value=static function($value,$present)use($type){\n            $bounded=is_string($value)&&strlen($value)<=8192;\n            return array(\'present\'=>$present,\'type\'=>$type($value),\'bounded\'=>$bounded,\'bytes\'=>$bounded?strlen($value):null,\'sha256\'=>$bounded?hash(\'sha256\',$value):null);\n        };\n        $descriptions=array(\'Body: the site returned an empty response. Ask the host to check the registration request to wp-admin/admin-ajax.php.\'=>\'empty\',\n            \'Body: a MainWP response was found but could not be read. Ask the host to check whether a plugin or proxy altered the response.\'=>\'unreadable-mainwp\',\n            \'Body: the site returned binary data, possibly encoded or compressed by the host. Ask the host to check response encoding for wp-admin/admin-ajax.php.\'=>\'binary\',\n            \'Body: the site returned a login or challenge page instead of the MainWP response. Check the site firewall, security and caching plugins.\'=>\'login-challenge\',\n            \'Body: the site returned an HTML page instead of the MainWP response. A firewall, security or caching plugin may have replaced it. Check those rules for wp-admin/admin-ajax.php.\'=>\'html\',\n            \'Body: the site returned text instead of the MainWP response. Ask the host to check the registration request to wp-admin/admin-ajax.php.\'=>\'text\',\n            \'Body: the site returned a MainWP error response. Follow the specific error message to complete the connection.\'=>\'mainwp-error\',\n            \'Body: received but not shown, because it may contain sensitive data.\'=>\'withheld\',\n            \'Body: no readable child response was returned.\'=>\'no-readable-response\');\n        $received=$out[\'response_diagnostic\']??null;\n        $wire_diagnostic=$hash_value($received,array_key_exists(\'response_diagnostic\',$out));\n        $wire_diagnostic[\'classification\']=is_string($received)?($descriptions[$received]??\'withheld\'):(array_key_exists(\'response_diagnostic\',$out)?\'withheld\':\'missing\');\n        $wire_diagnostic[\'classifier_source_sha256\']=\'0fdd6c437eda07281712846c554cb12b071d89b30d9a5d81815fedf352208596\';\n        $transport=array();\n        foreach(array(\'error_category\',\'error_code\',\'connection_step\')as$key){\n            $transport[$key]=$hash_value($out[$key]??null,array_key_exists($key,$out));\n            $transport[$key][\'classification\']=array_key_exists($key,$out)?\'withheld\':\'missing\';\n            if($key===\'connection_step\'){$transport[$key][\'classification\']=($out[$key]??null)===\'verify_credentials\'?\'mainwp-wrapper-matched\':$transport[$key][\'classification\'];$transport[$key][\'classifier_source_sha256\']=\'1b6e5765a162899526e289c8f5cb46e94a4b31bab7ea13c92633c02a9a6e72d1\';$transport[$key][\'meaning\']=\'transport-stage-not-credential-validation\';}\n        }\n        return array(\'native_response_http\'=>is_int($http)&&$http>=0&&$http<=599?$http:0,\n            \'native_child_error_code\'=>is_string($code)&&in_array($code,$codes,true)?$code:(array_key_exists(\'child_error_code\',$out)?\'withheld\':\'none\'),\n            \'native_result_type\'=>$type($result),\'native_result_has_error\'=>array_key_exists(\'error\',$r),\n            \'native_result_has_response\'=>array_key_exists(\'response\',$r),\'native_result_has_siteid\'=>array_key_exists(\'siteid\',$r),\n            \'native_result_error_type\'=>$type($error),\'native_failure\'=>$bounded?($known[$error]??\'withheld\'):\'withheld\',\n            \'native_error_bounded\'=>$bounded,\'native_error_bytes\'=>$bounded?strlen($error):null,\'native_error_sha256\'=>$bounded?hash(\'sha256\',$error):null,\n            \'native_output_type\'=>$type($output),\'native_response_shapes_evidence\'=>\'redacted-output-not-wire\',\'native_response_shapes\'=>$shapes,\n            \'native_response_diagnostic\'=>$wire_diagnostic,\'native_transport_fields\'=>$transport);\n    })($result,$output))."\\n";\n'

def registration_diagnostics(source):
    """Replace only the pinned failure echo; registration and refusal stay exact."""
    need(isinstance(source, str)
         and hashlib.sha256(source.encode()).hexdigest() == NATIVE_REGISTER_SHA256
         and source.count(REGISTRATION_FAILURE_ECHO) == 1
         and source.count(REGISTRATION_REFUSAL) == 1
         and source.index(REGISTRATION_FAILURE_ECHO) < source.index(REGISTRATION_REFUSAL))
    return source.replace(REGISTRATION_FAILURE_ECHO, REGISTRATION_DIAGNOSTIC)


ORIGINAL_ROUTER_SHA256 = '26f24ee04f3abbdb7e9b247b65a806df7c72c1ccedca10a99d5f82f618fe5203'
REGISTRATION_ROUTER_SHA256 = 'a4ec318acae97cdced00ab6a5d452a53aa2f1f896f380f92ea41556ccccbde9b'
DIAGNOSTIC_REGISTER_SHA256 = '612b0fba51e103cdd9593e9adeacbfa86cc11290840a1906fc391344528375c6'
REGISTRATION_CONTROL = '/fixture-control/mrn-seopress-registration'
REGISTRATION_BOOTSTRAP = '$d=\'/fixture-control/mrn-seopress-registration\';if(file_exists($d)||is_link($d)||!mkdir($d,0700)||!chown($d,(int)$argv[1])||!chgrp($d,(int)$argv[2]))throw new RuntimeException(\'Registration observer directory\');foreach([\'phase\'=>"registration\\n",\'journal.jsonl\'=>\'\']as$n=>$v){$p=$d.\'/\'.$n;$f=fopen($p,\'x+b\');if(!$f||!chmod($p,0600)||!chown($p,(int)$argv[1])||!chgrp($p,(int)$argv[2])||fwrite($f,$v)!==strlen($v))throw new RuntimeException(\'Registration observer file\');fclose($f);}'


def registration_observer_consumer(source, observer_sha256):
    import re
    need(hashlib.sha256(source.encode()).hexdigest() == DIAGNOSTIC_REGISTER_SHA256
         and re.fullmatch('[a-f0-9]{64}', observer_sha256))
    original = '$output=array();\n'
    prefix = "$registration_observer='/fixture-source/seopress-registration-observer.php';if(!is_file($registration_observer)||is_link($registration_observer)||hash_file('sha256',$registration_observer)!=='" + observer_sha256 + "')throw new RuntimeException('Exact registration observer required');require_once $registration_observer;$registration_reader=MRN_Seopress_Registration_Observer::snapshot();$registration_probe=array('event'=>'register-reg-error-3','sourceSha256'=>'b5f011fd4fbf367dda72ad793a8885475551112248b7494d93667a7bba9e8656','sourceLine'=>154);if(($registration_reader['phase']??null)!=='registration'||!in_array($registration_probe,$registration_reader['events']??array(),true))throw new RuntimeException('Registration probe observation required');echo wp_json_encode(array('registration_existing_reader_preflight'=>'PASS','reader_uid'=>posix_geteuid(),'source_event_count'=>$registration_reader['eventCount'])).\"\\n\";\n"
    need(source.count(original) == 1)
    source = source.replace(original, prefix + original)
    original = "        $transport=array();\n"
    extra = "        try{$registration_events=MRN_Seopress_Registration_Observer::snapshot();}catch(Throwable $ignored){$registration_events=array('result'=>'observer-refused');}\n"
    need(source.count(original) == 1)
    source = source.replace(original, extra + original)
    original = "'native_transport_fields'=>$transport);"
    need(source.count(original) == 1)
    source = source.replace(original, "'native_transport_fields'=>$transport,'native_registration_source_events'=>$registration_events);")
    original = '$site=MRN_MainWP_Operations_API::get_website('
    need(source.count(original) == 1)
    source = source.replace(original, 'MRN_Seopress_Registration_Observer::close();\n' + original)
    return source


def registration_observer_router(source):
    need(hashlib.sha256(source).hexdigest() == ORIGINAL_ROUTER_SHA256)
    anchor = b"$root = realpath( $_SERVER['DOCUMENT_ROOT'] ?? '' );"
    need(source.count(anchor) == 1)
    result = source.replace(anchor, b"require '/tmp/mrn-seopress-registration.php';\n" + anchor)
    need(hashlib.sha256(result).hexdigest() == REGISTRATION_ROUTER_SHA256)
    return result


REGISTRATION_FILESYSTEM_DIAGNOSTIC = 'if(getenv(\'MRN_DISPOSABLE_API_FIXTURE\')!==\'1\'||PHP_SAPI!==\'cli\'||!function_exists(\'posix_geteuid\')||!function_exists(\'posix_getegid\')||count($argv)!==3||!preg_match(\'/^[1-9][0-9]*$/D\',$argv[1])||!preg_match(\'/^[1-9][0-9]*$/D\',$argv[2])||posix_geteuid()!==(int)$argv[1]||posix_getegid()!==(int)$argv[2])throw new RuntimeException(\'SEOPRESS_REGISTRATION_FILESYSTEM_REFUSED\');\n$root=\'/var/www/html/wp-content\';$paths=array(\'content_root\'=>$root,\'uploads_parent\'=>$root.\'/uploads\',\'mainwp_base\'=>$root.\'/uploads/mainwp\');$rows=array();$ancestor_safe=true;\nforeach($paths as$name=>$path){$inspect=$ancestor_safe;if($inspect){clearstatcache(true,$path);$stat=@lstat($path);}else{$stat=false;}$available=is_array($stat);$directory=$available&&($stat[\'mode\']&0170000)===0040000;$link=$available&&($stat[\'mode\']&0170000)===0120000;$safe=$inspect&&$directory&&!$link;$rows[$name]=array(\'inspection\'=>$inspect?($available?\'observed\':\'unavailable\'):\'skipped-parent\',\'present\'=>$available?true:null,\'isdir\'=>$available?$directory:null,\'islink\'=>$available?$link:null,\'uid\'=>$available?$stat[\'uid\']:null,\'gid\'=>$available?$stat[\'gid\']:null,\'mode\'=>$available?($stat[\'mode\']&0777):null,\'is_writable\'=>$safe?is_writable($path):null,\'is_executable\'=>$safe?is_executable($path):null);$ancestor_safe=$safe;}\necho json_encode(array(\'native_registration_filesystem\'=>array(\'schema\'=>1,\'stage\'=>\'registration-failure\',\'identity\'=>\'actual-child-web-user\',\'uid\'=>posix_geteuid(),\'gid\'=>posix_getegid(),\'source_sha256\'=>\'721bf8ff12a105ba13a3891a1d2984d58a9aaecd520f8088e242db808d1af026\',\'paths\'=>$rows)))."\\n";'


def registration_filesystem_failure_metadata(source):
    """Read only fixed source-derived Child directories as its existing HTTP user."""
    import shlex
    anchor = '    docker exec "$fixture_child_cli" wp --allow-root eval \'echo wp_json_encode(array("native_child_key_registered"=>(bool)get_option("mainwp_child_pubkey")))."\\n";\'\n'
    need(source.count(anchor) == 1)
    command = '    docker exec --user "$child_web_uid:$child_web_gid" "$fixture_child_wp" php -r ' + shlex.quote(REGISTRATION_FILESYSTEM_DIAGNOSTIC) + ' "$child_web_uid" "$child_web_gid"\n'
    return source.replace(anchor, command + anchor)


REGISTRATION_UPLOADS_INITIALIZATION = 'if(getenv(\'MRN_DISPOSABLE_API_FIXTURE\')!==\'1\'||PHP_SAPI!==\'cli\'||!function_exists(\'posix_geteuid\')||posix_geteuid()!==0||count($argv)!==3||!preg_match(\'/^[1-9][0-9]*$/D\',$argv[1])||!preg_match(\'/^[1-9][0-9]*$/D\',$argv[2]))throw new RuntimeException(\'SEOPRESS_REGISTRATION_UPLOADS_REFUSED\');\n$uid=(int)$argv[1];$gid=(int)$argv[2];$root=\'/var/www/html/wp-content\';$parent=@lstat($root);$path=$root.\'/uploads\';$before=@lstat($path);\nif(!is_array($parent)||($parent[\'mode\']&0170000)!==0040000||($parent[\'mode\']&0777)!==0755||$parent[\'uid\']!==$uid||$parent[\'gid\']!==$gid||!is_array($before)||($before[\'mode\']&0170000)!==0040000||($before[\'mode\']&0777)!==0755||!(($before[\'uid\']===0&&$before[\'gid\']===0)||($before[\'uid\']===$uid&&$before[\'gid\']===$gid)))throw new RuntimeException(\'SEOPRESS_REGISTRATION_UPLOADS_REFUSED\');\n$changed=$before[\'uid\']===0;if($changed&&(!chown($path,$uid)||!chgrp($path,$gid)))throw new RuntimeException(\'SEOPRESS_REGISTRATION_UPLOADS_REFUSED\');clearstatcache(true,$path);$after=@lstat($path);\nforeach(array(\'dev\',\'ino\',\'mode\',\'nlink\')as$key)if(!is_array($after)||$before[$key]!==$after[$key])throw new RuntimeException(\'SEOPRESS_REGISTRATION_UPLOADS_REFUSED\');if($after[\'uid\']!==$uid||$after[\'gid\']!==$gid)throw new RuntimeException(\'SEOPRESS_REGISTRATION_UPLOADS_REFUSED\');\n$summary=static function($s){$r=array();foreach(array(\'dev\',\'ino\',\'mode\',\'nlink\',\'uid\',\'gid\')as$key)$r[$key]=$key===\'mode\'?($s[$key]&0777):$s[$key];return $r;};echo json_encode(array(\'native_registration_uploads_initialized\'=>\'PASS\',\'uid\'=>$uid,\'gid\'=>$gid,\'previous_owner\'=>$changed?\'fresh-root-cli\':\'existing-web-user\',\'before\'=>$summary($before),\'after\'=>$summary($after),\'mode_preserved\'=>true,\'same_inode\'=>true))."\\n";'
REGISTRATION_UPLOADS_WEB_PREFLIGHT = 'if(getenv(\'MRN_DISPOSABLE_API_FIXTURE\')!==\'1\'||PHP_SAPI!==\'cli\'||!function_exists(\'posix_geteuid\')||!function_exists(\'posix_getegid\')||count($argv)!==3||!preg_match(\'/^[1-9][0-9]*$/D\',$argv[1])||!preg_match(\'/^[1-9][0-9]*$/D\',$argv[2])||posix_geteuid()!==(int)$argv[1]||posix_getegid()!==(int)$argv[2])throw new RuntimeException(\'SEOPRESS_REGISTRATION_UPLOADS_REFUSED\');\n$path=\'/var/www/html/wp-content/uploads\';$s=@lstat($path);if(!is_array($s)||($s[\'mode\']&0170000)!==0040000||($s[\'mode\']&0777)!==0755||$s[\'uid\']!==posix_geteuid()||$s[\'gid\']!==posix_getegid()||!is_writable($path)||!is_executable($path))throw new RuntimeException(\'SEOPRESS_REGISTRATION_UPLOADS_REFUSED\');\necho json_encode(array(\'native_registration_uploads_web_preflight\'=>\'PASS\',\'uid\'=>posix_geteuid(),\'gid\'=>posix_getegid(),\'writable\'=>true,\'searchable\'=>true))."\\n";'
REGISTRATION_UPLOADS_SEAM = '  # Only the one normal registration runs as the HTTP user. Its private volume\n'


def registration_uploads_custody(source):
    """Give only the fresh fixture uploads parent to its actual HTTP owner."""
    import shlex
    need(source.count(REGISTRATION_UPLOADS_SEAM) == 1)
    setup = '  docker exec --user 0:0 "$fixture_child_wp" php -r ' + shlex.quote(REGISTRATION_UPLOADS_INITIALIZATION) + ' "$child_web_uid" "$child_web_gid"\n'
    check = '  docker exec --user "$child_web_uid:$child_web_gid" "$fixture_child_wp" php -r ' + shlex.quote(REGISTRATION_UPLOADS_WEB_PREFLIGHT) + ' "$child_web_uid" "$child_web_gid"\n'
    return source.replace(REGISTRATION_UPLOADS_SEAM, setup + check + REGISTRATION_UPLOADS_SEAM)


def stage_registration_observer(source, destination, observer):
    import shlex
    router = destination / 'tests/runtime/native-editorial-router.php'
    router.write_bytes(registration_observer_router(router.read_bytes()))
    helper = destination / 'tests/runtime/seopress-registration-observer.php'
    helper.write_bytes(observer.read_bytes())
    helper.chmod(0o644)
    helper_sha = hashlib.sha256(helper.read_bytes()).hexdigest()
    registration = destination / 'tests/runtime/native-register.php'
    registration.write_text(registration_observer_consumer(registration.read_text(), helper_sha))
    subprocess.run(['php', '-l', str(registration)], check=True, capture_output=True)
    subprocess.run(['php', '-l', str(helper)], check=True, capture_output=True)
    launch = '    docker exec --detach --user "$child_web_uid:$child_web_gid" --env PHP_CLI_SERVER_WORKERS=2 "$fixture_child_wp" php -S 0.0.0.0:8081 -t /var/www/html /tmp/mrn-editorial-router.php\n'
    need(source.count(launch) == 1)
    commands = ('    docker cp "$fixture_source_root/tests/runtime/seopress-registration-observer.php" "$fixture_child_wp:/tmp/mrn-seopress-registration.php"\n'
                '    docker exec "$fixture_child_wp" chmod 644 /tmp/mrn-seopress-registration.php\n'
                '    docker exec "$fixture_child_wp" php -r ' + shlex.quote("if(hash_file('sha256','/tmp/mrn-seopress-registration.php')!==$argv[1])exit(64);") + ' ' + shlex.quote(helper_sha) + '\n'
                '    docker exec "$fixture_child_wp" php -r ' + shlex.quote(REGISTRATION_BOOTSTRAP) + ' "$child_web_uid" "$child_web_gid"\n')
    source = registration_filesystem_failure_metadata(source)
    source = registration_uploads_custody(source)
    return source.replace(launch, commands + launch), {'observer_sha256': helper_sha,
        'control_path': REGISTRATION_CONTROL, 'original_router_sha256': ORIGINAL_ROUTER_SHA256,
        'consumed_router_sha256': REGISTRATION_ROUTER_SHA256,
        'prior_registration_sha256': DIAGNOSTIC_REGISTER_SHA256,
        'consumed_registration_sha256': hashlib.sha256(registration.read_bytes()).hexdigest(),
        'profile_files_modified': False, 'source_phase_only': True}


def main():
    if len(sys.argv) == 4 and sys.argv[1] == '--verify-package':
        verify_package(Path(sys.argv[2]).resolve(strict=True), Path(sys.argv[3]).resolve(strict=True))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['provider-root', 'fixture-root', 'runner-root']:
        parser.add_argument('--' + name, type=Path, required=True)
    parser.add_argument('--candidate-commit', required=True)
    args = parser.parse_args()
    candidate = args.provider_root.resolve(strict=True)
    need(args.candidate_commit == PROVIDER and git(candidate, 'rev-parse', 'HEAD').decode().strip() == PROVIDER)
    need(not git(candidate, 'status', '--porcelain', '--untracked-files=no').strip())
    composer = candidate / 'tests/runtime/prepare-editorial-compat.py'
    need(hashlib.sha256(composer.read_bytes()).hexdigest() == COMPOSER_SHA256)
    spec = importlib.util.spec_from_file_location('reviewed_provider_composer', composer)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    need(module.authorized_environment(os.environ)
         and os.environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
         and os.environ.get('MRN_DISPOSABLE_EDITORIAL_SEOPRESS') == '1'
         and os.environ.get('MRN_DISPOSABLE_EDITORIAL_ACF', '0') == '0'
         and os.environ.get('MRN_DISPOSABLE_CONTENT_SSH', '0') == '0')
    need(os.environ.get('MRN_EDITORIAL_PREVIEW_ONLY') == '1'
         or os.environ.get('MRN_DISPOSABLE_PROTECTED_QA') == '1')
    base = Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(prefix='mrn-editorial-seopress-') as private:
        destination = Path(private) / 'fixture'
        destination.mkdir(mode=0o700)
        receipt = module.compose(args.fixture_root.resolve(strict=True), candidate, destination,
                                 args.runner_root.resolve(strict=True) / 'test/fixtures/native-wordpress-image.patch')
        registration = destination / 'tests/runtime/native-register.php'
        registration.write_text(registration_diagnostics(registration.read_text()))
        lint = subprocess.run(['php', '-l', str(registration)], capture_output=True, timeout=15)
        need(lint.returncode == 0)
        harness = destination / 'tests/runtime/run-dashboard-api.sh'
        text = harness.read_text()
        text = disable_fixture_cron(text)
        text, registration_observer_proof = stage_registration_observer(text, destination, base / 'seopress-registration-observer.php')
        anchor = '    docker exec -e MRN_DISPOSABLE_NATIVE_WEB_UID="$child_web_uid" -e MRN_DISPOSABLE_NATIVE_WEB_GID="$child_web_gid" "$fixture_child_cli" wp --allow-root eval-file /fixture-source/native-editorial-child.php\n'
        setup = '    python3 ' + __import__('shlex').quote(str(base / 'setup-seopress-editorial.py')) + ' "$fixture_dir" "$fixture_child_wp" "$fixture_child_cli" ' + __import__('shlex').quote(str(candidate)) + '\n'
        text = module.replace_once(text, anchor, anchor + setup)
        build = 'python3 ' + __import__('shlex').quote(str(candidate / 'tools/package-release.py')) + ' --ref HEAD --output-dir "$fixture_dir/provider-package"'
        proof = '\npython3 ' + __import__('shlex').quote(str(Path(__file__).resolve())) + ' --verify-package ' + __import__('shlex').quote(str(candidate)) + ' "$fixture_dir/provider-package"'
        text = append_package_proof(text, build, proof)
        harness.write_text(text)
        receipt['seopress_extension'] = {'schema': 1, 'composer_sha256': COMPOSER_SHA256,
                                        'base_composition_sha256': receipt['composition_sha256'],
                                        'composition_sha256': hashlib.sha256(harness.read_bytes()).hexdigest(),
                                        'provider_runtime_commit': PROVIDER,
                                        'fixture_cron_disabled_before_boot': True,
                                        'native_register_original_sha256': NATIVE_REGISTER_SHA256,
                                        'native_response_classifier_source_sha256': REGISTRATION_UX_SOURCE_SHA256,
                                        'native_register_consumed_sha256': hashlib.sha256(registration.read_bytes()).hexdigest(),
                                        'registration_failure_metadata_only': True,
                                        'registration_observer': registration_observer_proof,
                                        'source_pins_unchanged': True, 'production_modified': False}
        print(json.dumps(receipt), flush=True)
        env = dict(os.environ, MRN_DISPOSABLE_NATIVE_DB_HOOK=str(destination / 'tests/runtime/native-db-hook.sh'))
        result = subprocess.run(['bash', str(harness)], env=env)
        raise SystemExit(result.returncode)


if __name__ == '__main__':
    main()
