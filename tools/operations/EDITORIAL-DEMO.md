# Disposable team content demonstration

The read-only catalog keeps its seven tools. The editorial catalog retains
five more tools for existing records and operation review. Two independent
options extend the editorial catalog. Both are off by default. They require
approved team membership, Google delegation and the appropriate OAuth scopes.

## Pages and posts

With `teamEditorial` enabled, use the exact development fixture
`https://child.fixture.example.invalid`. Keep the read-only connection unchanged.

1. Find an existing record with `search_website_content`. Use
   `read_website_content` to check its status, ID and snapshot digest.
2. Call `prepare_content_draft` with a page or post type, distinct title, slug,
   reason and request key. Expect a draft preview with no assigned ID.
3. Separately call `prepare_content_status` on an existing draft using the
   exact ID, type and snapshot digest. Publishing and returning a published
   record to draft are separate requests.
4. Verify the original requester can inspect the preview and a different
   staff member cannot retrieve its contents. Expect `EDITORIAL_QA_UNQUALIFIED`
   and no approval digest. Approval and execution must fail before any backup
   or write. Re-read the original record and compare its snapshot.

The runner checks the operation, database preimage, independent readback
and anonymous visibility evidence. Protected execution still requires the
trusted runner to reproduce the changes and verify recovery itself. An ACF
receipt cannot authorize these operations. Deleting a draft cannot substitute
for restoring its exact preimage.

## Stylesheet requests

Set `teamCssRequests.policyPath` to an absolute path for the approved code
policy. Use `inspect_theme_css` for one enrolled theme CSS file. Supply the
observed digest and proposed content to `prepare_css_request`. Review the
exact change before using `propose_css_change` with explicit confirmation.
The gateway checks the original requester, current policy, signed QA and
source again. A legacy request ends with a recorded review request. A
Git-managed request requires a pinned private repository and ends with a
verified one-file pull request. Neither path merges or deploys changes.

Run these tests from `tools/operations`.

```sh
node --test test/team-catalog.test.mjs test/team-css.test.mjs test/team-editorial-workflow.test.mjs test/editorial-qa.test.mjs
```

## Native Child adapter reproduction

This runs actual WordPress, PHP and InnoDB, without MainWP transport, protected
QA, an ACF runtime, a remote backup, or a recovery executor. The script starts
a scratch DB on a private Unix socket with TCP disabled, uses a cached
WordPress 7.1.3 ZIP and PHP 8.2, and removes its own scratch files. Run from the
gateway worktree alongside the pinned `enhanced-mcp-provider` worktree.
The provider pin is `f59977feeddc9542e826f55e3a9d784e9fc40bcc`.

```bash
set -eu
provider="$(cd ../enhanced-mcp-provider && pwd -P)"
test "$(git -C "$provider" rev-parse HEAD)" = f59977feeddc9542e826f55e3a9d784e9fc40bcc
test -z "$(git -C "$provider" status --porcelain)"
test_file="$PWD/tools/operations/test/runtime/editorial-wordpress.php"
scratch="$(mktemp -d /tmp/mrn-editorial-wp.XXXXXXXX)"
cleanup() {
  if [ -S "$scratch/db.sock" ]; then
    mysqladmin --no-defaults --protocol=SOCKET --socket="$scratch/db.sock" -u root shutdown >/dev/null 2>&1 || true
  fi
  python3 -c 'import pathlib,re,shutil,sys; p=pathlib.Path(sys.argv[1]); assert p.parent == pathlib.Path("/tmp") and re.fullmatch(r"mrn-editorial-wp\.[A-Za-z0-9]{8}", p.name) and not p.is_symlink(); shutil.rmtree(p)' "$scratch"
}
trap cleanup EXIT
chmod 700 "$scratch"
cd "$scratch"
unzip -q "$HOME/.wp-cli/cache/core/wordpress-7.1.3-en_US.zip"
mkdir "$scratch/data"
mysqld --no-defaults --initialize-insecure --datadir="$scratch/data" >"$scratch/init.log" 2>&1
mysqld --no-defaults --skip-networking --mysqlx=OFF --socket="$scratch/db.sock" --datadir="$scratch/data" --pid-file="$scratch/db.pid" --log-error="$scratch/mysql.log" &
for i in $(seq 1 60); do
  if mysqladmin --no-defaults --protocol=SOCKET --socket="$scratch/db.sock" -u root ping >/dev/null 2>&1; then break; fi
  sleep 1
done
mysql --no-defaults --protocol=SOCKET --socket="$scratch/db.sock" -u root -e 'CREATE DATABASE mrn_editorial'
export WP_CLI_CONFIG_PATH=/dev/null
export WP_CLI_CACHE_DIR="$scratch/wp-cache"
export MRN_EDITORIAL_PROVIDER="$provider"
export MRN_EDITORIAL_WORDPRESS_FIXTURE=1
wp_fixture() {
  /opt/homebrew/opt/php@8.2/bin/php /opt/homebrew/bin/wp --path="$scratch/wordpress" "$@"
}
wp_fixture config create --dbname=mrn_editorial --dbuser=root --dbhost="localhost:$scratch/db.sock" --skip-check --skip-salts
wp_fixture config set WP_ENVIRONMENT_TYPE local
wp_fixture config set WP_HTTP_BLOCK_EXTERNAL true --raw
wp_fixture config set DISABLE_WP_CRON true --raw
wp_fixture config set WP_AUTO_UPDATE_CORE false --raw
openssl rand -hex 32 | wp_fixture core install --url=https://child.fixture.example.invalid --title='Scratch editorial fixture' --admin_user=editorial-fixture --admin_email=fixture@example.invalid --skip-email --prompt=admin_password >/dev/null
wp_fixture rewrite structure '/%postname%/'
wp_fixture eval-file "$test_file"
```

The separate Linux adapter run on WordPress 7.2 covered both pages and
posts. Only the expected core publication markers are accepted. Unrelated
metadata must remain unchanged. The disposable database checks verified
preimages in a second isolated database and observed anonymous access
change from restricted to public and back. These checks alone cannot
authorize a protected MCP operation.
