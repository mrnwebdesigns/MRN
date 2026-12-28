# Disposable MainWP B2 recovery verification

The verifier restores an approved MainWP 6.5.2 encrypted incremental chain in a disposable WordPress runtime. It reads exact B2 object keys, resumes partially downloaded artifacts, and uses the MainWP test-restore sandbox to import the selected snapshot's database and reconstruct files. It applies incremental deletion lists in chain order before running assertions.

The evidence covers a scratch restore. Deployment checkpoint qualification and pre-write recovery follow the existing Stack policy. The initial candidate supports MainWP's format 1 bundles with a full base, at least one incremental, an encrypted database dump at the selected snapshot, and backup-time SHA-256 evidence. Format 2, multisite, subdirectory installs, DB-only backups, unencrypted bundles, and missing recovery material require a separate workflow.

## Prepare the runtime and approval

Use a new disposable Linux runtime with an encrypted working volume, a fresh loopback-only WordPress instance, MainWP Dashboard **6.5.2**, WP-CLI, a dedicated local MariaDB/MySQL instance, and PHP 8.3 or newer with mysqli, POSIX, ctype, OpenSSL and the native archive extensions for the chain. Use at least 512 MiB PHP memory. Allow outbound connections only to DNS and the approved B2 regional S3 endpoint over HTTPS. Use a fresh Dashboard install without enrollment records, paired Childs, unrelated plugins, or a public hostname. Do not boot or serve recovered WordPress files. There is no need to copy a Dashboard database, SSH credentials, or the Dashboard's key file.

Grant the local WP database account access to its disposable Dashboard schema and native *mainwp_tr_* scratch schemas only. It needs to be able to create, import and drop these scratch schemas. Leave the MainWP Test Restore database override unset. Size private disk for staged plaintext archives, their extracted files, and SQL import. Large uncompressed SQL dumps can require more PHP memory. The verifier limits the decompressed dump to the smaller of one quarter of configured memory and 1 GiB.

Create private directories owned by the CLI user with mode 0700. Place them outside all webroots and aliases and verify that fact before setting MainWP's private-root confirmation. Configure the disposable *wp-config.php* as shown.

    define( 'WP_ENVIRONMENT_TYPE', 'local' );
    define( 'DISABLE_WP_CRON', true );
    define( 'WP_DEBUG', false );
    define( 'WP_DEBUG_LOG', false );
    define( 'MRN_DISPOSABLE_RECOVERY_ROOT', '/absolute/private/recovery' );
    define( 'MAINWP_BACKUP_PRIVATE_DIR', '/absolute/private/recovery/native' );
    define( 'MAINWP_BACKUP_VERIFIED_PRIVATE_DIR', '/absolute/private/recovery/native' );

Set both WordPress URL values to the instance's literal loopback URL under *127.0.0.1*. Use a local DB socket or a loopback DB endpoint. Under the recovery root create one 0700 job directory for the approved run. Place *approval.json* in it at mode 0600, using the following shape. The owner or protected workflow approves the exact values from the known MainWP backup records. Never discover a chain by listing a bucket. Obtain the table prefix and sample file hashes independently for the approved point in time. At least one expected file hash is required. Use *null* for a file expected to have been deleted.

    {
      "origin": "https://origin.example",
      "site_id": 85,
      "snapshot_id": 102,
      "chain": [
        {"id": 101, "prefix": "85-approved-site/101/"},
        {"id": 102, "prefix": "85-approved-site/102/"}
      ],
      "region": "us-west-004",
      "bucket": "approved-private-recovery-bucket",
      "expires_at": 0,
      "table_prefix": "wp_",
      "hummingbird": false,
      "files": {
        "wp-content/uploads/known-file.txt": "0000000000000000000000000000000000000000000000000000000000000000",
        "wp-content/uploads/removed-file.txt": null
      }
    }

Use the ordered base-to-leaf IDs and exact recorded prefixes, a real approval expiry in Unix seconds within seven days, and actual assertions. The example values are illustrative. The approval must attest that the site is outside the Hummingbird cohort. MainWP's authenticated manifests then independently bind each snapshot to the exact site ID, origin and parent. Approval changes require a fresh job. Protect the approval directory against modification by other users or processes.

Obtain a B2 application key restricted to reads for the approved bucket and the narrowest available key prefix. Do not use a storage administration key. Through the operator's secret manager, write a separate owner-only regular file at mode 0600 on private temporary storage containing *access_key*, *secret_key* and *passphrase*. The passphrase is the MainWP recovery passphrase for these bundles. Pass the file through stdin. Keep it outside the job and remove it through the protected route after the run. The tool does not persist these fields or load them from the environment. Only the B2 key is used for signed storage requests. MainWP opens the encrypted archives locally.

## Run and record

Run as the disposable instance's unprivileged CLI user with the working root already configured.

    wp --path=/path/to/disposable-wordpress eval-file /path/to/verify.php stage approved-job 240 < /private/secret-input.json
    wp --path=/path/to/disposable-wordpress eval-file /path/to/verify.php verify approved-job < /private/secret-input.json
    wp --path=/path/to/disposable-wordpress eval-file /path/to/verify.php abort approved-job

Repeat *stage* on *pending*. Each slice checks its time budget between object requests. A bounded in-flight request may finish after a slice expires. Authenticated manifests, completed artifacts and chunk boundaries stay in the private workspace. A new process truncates a partially written chunk to the prior boundary. If a read fails, retry the same job after resolving the storage error. For an integrity failure, investigate and abort the job. A different approval or bundle starts in a fresh directory.

Run *verify* after *staged*. It reauthenticates locally cached manifests and rehashes needed archives before importing anything. It applies file volumes and tombstones in chain order and imports the leaf database. It checks the restored WordPress *home* and *siteurl*, database rows, file hashes and expected absences. It does not fetch from B2 during verification. Format 1 file checks cover the supplied paths and explicit tombstones. They do not prove a full per-file inventory match or include root-aware layout reconciliation.

The JSON result records the approval hash, IDs, authenticated B2 manifest hashes, assertion counts and cleanup status on success. Keep the result in the protected evidence record. A normal verification attempt removes staged files and scratch data even if an assertion fails. If the process is killed during verification, resume *verify* or run *abort* against the same private job and approval. The scratch journal binds the cleanup to the schema and directory created by this job. Abort works after expiry and requires no secrets. A failed cleanup requires operator inspection of that exact journal and destruction of the disposable runtime before any readiness claim.

## Disposable qualification

The test harness uses MainWP Dashboard 6.5.2 and real WordPress, WP-CLI, ZIP extraction and MariaDB. It substitutes object files at the WordPress HTTP boundary, after the native S3 signer builds the request. Run it inside the MRN Engine fixture with a private network namespace containing only loopback. Copy *verify.php*, *bundle.php*, and *tests/make-fixture.php* to the chroot's */fixture/recovery-fixture*. Install *tests/transport-fixture.php* as a fixture-only MU plugin, create */fixture/recovery/demo-job*, and run *make-fixture.php* once using the same disposable WP-CLI context. Run the tests with the fixture path.

    MRN_RECOVERY_FIXTURE=/path/to/isolated-artifact python3 tools/site-deploy/recovery/tests/test_disposable.py -v

The test harness checks the namespace before any test actions. It generates protected fixture credentials and uses a full snapshot plus two incrementals. It exercises timeout and mid-chunk resumption, an offline final verification, and scratch database and directory cleanup after a simulated hard stop. The fixture does not contact a live B2 bucket.
