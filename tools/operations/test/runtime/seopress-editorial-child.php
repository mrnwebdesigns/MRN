<?php
/**
 * Initialize only the separately owned supported SEOPress editorial fixture.
 *
 * @package MRN_MainWP_Fixture
 */

if ( getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) !== '1' || ! defined( 'WP_CLI' ) || ! WP_CLI || wp_get_environment_type() !== 'local' || untrailingslashit( home_url() ) !== 'https://child.fixture.example.invalid' || ! defined( 'SEOPRESS_VERSION' ) || SEOPRESS_VERSION !== '10.3' || ! defined( 'SEOPRESS_PRO_VERSION' ) || SEOPRESS_PRO_VERSION !== '10.3' ) {
	throw new RuntimeException( 'Owned genuine SEOPress fixture required.' );
}
if ( ! get_userdata( 1 ) || ! user_can( 1, 'edit_pages' ) ) {
	throw new RuntimeException( 'Actual disposable WordPress administrator required.' ); }
wp_set_current_user( 1 );

if ( file_exists( '/fixture-private/seopress-baseline.json' ) || get_page_by_path( 'seopress-keyword-sentinel', OBJECT, 'page' ) ) {
	throw new RuntimeException( 'Fresh independently named scenario required.' ); }
// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Fixed private fixture identity file, never a remote URL.
$identity = json_decode( file_get_contents( '/fixture-private/child-info.json' ), true );
$target   = get_post( $identity['post_id'] ?? 0 );
if ( ! $target || 'page' !== $target->post_type || 'publish' !== $target->post_status || 'native-child-fixture' !== $target->post_name || '0' !== get_option( 'mainwp_child_changes_logs_enabled' ) ) {
	throw new RuntimeException( 'Existing editorial fixture dataset required.' );
}

/**
 * Initialize only the pinned empty native task schema before baseline capture.
 *
 * @return array Closed source and independent schema-readback evidence.
 */
function mrn_seopress_initialize_native_backup_schema() {
	global $wpdb;
	$source_hash = '99387fd7710c670dae9472529da732933ea1db24ee871952df1122a266f6b8a3';
	$source      = WP_PLUGIN_DIR . '/mainwp-child/class/class-mainwp-child-backup-task.php';
	$class       = '\MainWP\Child\MainWP_Child_Backup_Task';
	if ( 'wp_' !== $wpdb->prefix || ! class_exists( $class ) || ! is_file( $source ) || is_link( $source ) || ( new ReflectionMethod( $class, 'install' ) )->getFileName() !== $source ) {
		throw new RuntimeException( 'Pinned native task installer identity required.' );
	}
	// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_hash_file -- Fixed public pinned plugin source attestation.
	if ( hash_file( 'sha256', $source ) !== $source_hash ) {
		throw new RuntimeException( 'Pinned native task installer source required.' );
	}
	$table = 'wp_mainwp_child_backup_task';
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Exact prebaseline schema identity and absence check.
	$present = $wpdb->get_results( $wpdb->prepare( 'SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s', $table ), ARRAY_A );
	if ( $wpdb->last_error || ! is_array( $present ) || ( array() !== $present && array( array( 'TABLE_NAME' => $table, 'TABLE_TYPE' => 'BASE TABLE' ) ) !== $present ) ) {
		throw new RuntimeException( 'Native task schema absence could not be verified.' );
	}
	$initial_state = $present ? 'empty' : 'absent';
	if ( $present ) {
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Reject tasks before the installer can enter its repair paths.
		$count = $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i', $table ) );
		if ( $wpdb->last_error || '0' !== (string) $count ) {
			throw new RuntimeException( 'Native task schema must be empty before initialization.' );
		}
	}
	\MainWP\Child\MainWP_Child_Backup_Task::instance()->install();
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Independent actual installed column schema, no cached inventory.
	$columns = $wpdb->get_results( $wpdb->prepare( 'SHOW COLUMNS FROM %i', $table ), ARRAY_A );
	$expected_columns = array(
		array( 'task_id', 'varchar(64)', 'NO', 'PRI', null, '' ),
		array( 'phase', 'varchar(20)', 'NO', 'MUL', 'queued', '' ),
		array( 'active_slot', 'tinyint(3) unsigned', 'YES', 'UNI', null, '' ),
		array( 'restore_id', 'varchar(64)', 'YES', 'UNI', null, '' ),
		array( 'type', 'varchar(20)', 'NO', '', 'full', '' ),
		array( 'sub_state', 'longtext', 'YES', '', null, '' ),
		array( 'started_at', 'datetime', 'YES', '', null, '' ),
		array( 'last_progress_at', 'datetime', 'YES', '', null, '' ),
		array( 'max_wall_clock_at', 'datetime', 'YES', '', null, '' ),
		array( 'resume_count', 'int(11)', 'NO', '', '0', '' ),
		array( 'max_resumes', 'int(11)', 'NO', '', '6', '' ),
		array( 'lease_owner', 'varchar(64)', 'YES', '', null, '' ),
		array( 'lease_expires_at', 'datetime', 'YES', '', null, '' ),
		array( 'version', 'bigint(20) unsigned', 'NO', '', '0', '' ),
	);
	$observed_columns = array();
	foreach ( is_array( $columns ) ? $columns : array() as $column ) {
		$observed_columns[] = array( $column['Field'] ?? null, $column['Type'] ?? null, $column['Null'] ?? null, $column['Key'] ?? null, $column['Default'] ?? null, $column['Extra'] ?? null );
	}
	if ( $wpdb->last_error || $observed_columns !== $expected_columns ) {
		throw new RuntimeException( 'Exact native task column schema required.' );
	}
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Independently require exactly the four pinned installer indexes.
	$indexes = $wpdb->get_results( $wpdb->prepare( 'SHOW INDEX FROM %i', $table ), ARRAY_A );
	$observed_indexes = array();
	foreach ( is_array( $indexes ) ? $indexes : array() as $index ) {
		$name = $index['Key_name'] ?? '';
		if ( isset( $observed_indexes[ $name ] ) || ! isset( $index['Non_unique'], $index['Seq_in_index'] ) ) {
			throw new RuntimeException( 'Native task index multiplicity refused.' );
		}
		$observed_indexes[ $name ] = array( (string) $index['Non_unique'], (string) $index['Seq_in_index'], $index['Column_name'] ?? null, $index['Sub_part'] ?? null, $index['Index_type'] ?? null, $index['Collation'] ?? null );
	}
	$expected_indexes = array(
		'PRIMARY'          => array( '0', '1', 'task_id', null, 'BTREE', 'A' ),
		'phase'            => array( '1', '1', 'phase', null, 'BTREE', 'A' ),
		'uniq_active_task' => array( '0', '1', 'active_slot', null, 'BTREE', 'A' ),
		'uniq_restore_id'  => array( '0', '1', 'restore_id', null, 'BTREE', 'A' ),
	);
	ksort( $observed_indexes );
	ksort( $expected_indexes );
	if ( $wpdb->last_error || $observed_indexes !== $expected_indexes ) {
		throw new RuntimeException( 'Exact native task index schema required.' );
	}
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Fixed table engine and zero-row readback after actual installer.
	$engine = $wpdb->get_var( $wpdb->prepare( 'SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s', $table ) );
	if ( $wpdb->last_error || 'InnoDB' !== $engine ) {
		throw new RuntimeException( 'Native task InnoDB engine required.' );
	}
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Exact version option must be persisted without autoload.
	$version = $wpdb->get_results( $wpdb->prepare( 'SELECT option_value, autoload FROM %i WHERE option_name = %s', $wpdb->options, 'mainwp_child_backup_task_db_version' ), ARRAY_A );
	if ( $wpdb->last_error || ! is_array( $version ) || count( $version ) !== 1 || '1.2.0' !== ( $version[0]['option_value'] ?? null ) || ! in_array( $version[0]['autoload'] ?? null, array( 'no', 'off' ), true ) || '1.2.0' !== get_option( 'mainwp_child_backup_task_db_version' ) ) {
		throw new RuntimeException( 'Native task version persistence required.' );
	}
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Installer may not create tasks in this fixture.
	$count = $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i', $table ) );
	if ( $wpdb->last_error || '0' !== (string) $count ) {
		throw new RuntimeException( 'Native task schema must remain empty.' );
	}
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Retain the complete raw installed schema hash, not a normalized substitute.
	$create = $wpdb->get_row( $wpdb->prepare( 'SHOW CREATE TABLE %i', $table ), ARRAY_N );
	if ( $wpdb->last_error || ! is_array( $create ) || count( $create ) !== 2 || $create[0] !== $table || ! is_string( $create[1] ) || '' === $create[1] ) {
		throw new RuntimeException( 'Native task complete schema readback required.' );
	}
	return array(
		'schema'               => 1,
		'source_sha256'        => $source_hash,
		'table'                => $table,
		'version'              => '1.2.0',
		'initial_state'        => $initial_state,
		'rows'                 => 0,
		'column_count'         => 14,
		'index_count'          => 4,
		'engine'               => $engine,
		'columns_verified'     => true,
		'indexes_verified'     => true,
		'version_nonautoload'  => true,
		'schema_sha256'        => hash( 'sha256', $create[1] ),
	);
}

$native_schema_mode = getenv( 'MRN_SEOPRESS_NATIVE_BACKUP_SCHEMA' );
if ( ! in_array( $native_schema_mode, array( '0', '1' ), true ) ) {
	throw new RuntimeException( 'Explicit native task schema fixture selection required.' );
}
$native_backup_schema = '1' === $native_schema_mode ? mrn_seopress_initialize_native_backup_schema() : null;

$toggle = get_option( 'seopress_toggle' );
if ( ! is_array( $toggle ) || '1' !== ( $toggle['toggle-instant-indexing'] ?? null ) ) {
	throw new RuntimeException( 'Genuine activation state required.' );
}
// This exact public setting is initialized before baseline; the default-on
// scenario is retained independently and remains unsupported for execution.
$toggle['toggle-instant-indexing'] = '0';
update_option( 'seopress_toggle', $toggle );
if ( seopress_get_toggle_option( 'instant-indexing' ) !== '0' ) {
	throw new RuntimeException( 'Public no-external-indexing state did not persist.' );
}
$body = '<p>Independent current editorial fixture verifies careful publishing, meaningful documentation, stable navigation, thoughtful typography, accessible presentation, reliable architecture, predictable maintenance, transparent delivery, practical collaboration, healthy operations, consistent branding, useful resources, readable guidance, accurate instructions, comprehensive examples, trusted ownership, measured quality, disciplined improvement, and deliberate content preservation. Separate keyword records must remain unchanged throughout each approved operation and reversal.</p>';
if ( is_wp_error(
	wp_update_post(
		wp_slash(
			array(
				'ID'           => (int) $target->ID,
				'post_content' => $body,
			)
		),
		true
	)
) ) {
	throw new RuntimeException( 'Meaningful target seed refused.' );
}
$sentinel = wp_insert_post(
	wp_slash(
		array(
			'post_type'    => 'page',
			'post_status'  => 'publish',
			'post_title'   => 'Independent SEOPress keyword sentinel',
			'post_name'    => 'seopress-keyword-sentinel',
			'post_content' => str_replace( 'Independent current editorial fixture', 'Unrelated keyword preservation sentinel', $body ),
		)
	),
	true
);
if ( is_wp_error( $sentinel ) || ! $sentinel ) {
	throw new RuntimeException( 'Non-target keyword sentinel refused.' );
}
$metadata = array(
	'mrn_seo_title'       => 'Retired MRN title remains distinct é雪',
	'mrn_seo_description' => 'Retired MRN description source only',
	'_wds_title'          => 'Retired SmartCrawl DIFFERENT destination',
	'_wds_metadesc'       => 'Retired SmartCrawl description differs from MRN',
);
foreach ( $metadata as $key => $value ) {
	update_post_meta( $target->ID, $key, $value );
	if ( get_post_meta( $target->ID, $key, true ) !== $value ) {
		throw new RuntimeException( 'Exact retired metadata fixture values required.' ); }
}
update_post_meta( $sentinel, 'mrn_seopress_unrelated_sentinel', 'Untouched keyword and metadata sentinel é雪' );
global $wpdb;
$keywords = $wpdb->prefix . 'seopress_significant_keywords';
// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Independent fixture baseline must attest actual vendor rows.
$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM %i ORDER BY id', $keywords ), ARRAY_A );
if ( $wpdb->last_error || ! is_array( $rows ) || count( $rows ) > 50000 ) {
	throw new RuntimeException( 'Actual vendor keyword index unavailable.' );
}
$target_rows    = array_values(
	array_filter(
		$rows,
		static function ( $row ) use ( $target ) {
			return (int) $row['post_id'] === (int) $target->ID;
		}
	)
);
$unrelated_rows = array_values(
	array_filter(
		$rows,
		static function ( $row ) use ( $target ) {
			return (int) $row['post_id'] !== (int) $target->ID;
		}
	)
);
if ( ! $target_rows || ! $unrelated_rows || ! array_filter(
	$unrelated_rows,
	static function ( $row ) use ( $sentinel ) {
		return (int) $row['post_id'] === (int) $sentinel; }
) ) {
	throw new RuntimeException( 'Non-vacuous genuine keyword indexes required.' );
}
$proof         = array(
	'schema'                      => 1,
	'scenario'                    => 'seopress-10.3-no-external-indexing',
	'native_backup_schema'        => $native_backup_schema,
	'target_id'                   => (int) $target->ID,
	'unrelated_id'                => (int) $sentinel,
	'target_keyword_rows'         => count( $target_rows ),
	'unrelated_keyword_rows'      => count( $unrelated_rows ),
	'unrelated_keywords_sha256'   => hash( 'sha256', wp_json_encode( $unrelated_rows ) ),
	'retired_metadata_sha256'     => hash( 'sha256', wp_json_encode( $metadata ) ),
	'public_indexing_toggle'      => seopress_get_toggle_option( 'instant-indexing' ),
	'mainwp_logging'              => get_option( 'mainwp_child_changes_logs_enabled' ),
	'production_modified'         => false,
	'default_on_scenario_changed' => false,
);
$baseline_path = '/fixture-private/seopress-baseline.json';
// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents, WordPress.WP.AlternativeFunctions.file_system_operations_chmod -- Fixed owned fixture evidence requires restrictive local custody.
if ( file_exists( $baseline_path ) || file_put_contents( $baseline_path, wp_json_encode( $proof ) ) === false || ! chmod( $baseline_path, 0600 ) ) {
	throw new RuntimeException( 'Private SEOPress baseline custody refused.' );
}
echo wp_json_encode( array( 'seopress_fixture_prebaseline' => $proof ) ) . "\n";
