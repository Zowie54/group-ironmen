use deadpool_postgres::{ManagerConfig, Object, Pool, RecyclingMethod};
use std::env;
use tokio_postgres::NoTls;

use server::alch_blacklist;
use server::config::Config;
use server::db;
use server::models::CreateGroup;

/// Serializes integration tests since they all share the same database
/// and each test drops/recreates the schema.
static TEST_MUTEX: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Create a connection pool for the test database.
///
/// By default, reads connection parameters from `config.toml` (same file
/// the server uses) but overrides the database name to `group_ironmen_test`.
///
/// To use a completely custom connection string, set the `TEST_DATABASE_URL`
/// environment variable:
///
///   TEST_DATABASE_URL="postgres://postgres:password@localhost:5432/group_ironmen_test"
///
/// Integration tests require a running PostgreSQL instance with a
/// `group_ironmen_test` database. Run them with:
///
///   cargo test
async fn create_test_pool() -> Pool {
    let mut cfg = if let Ok(url) = env::var("TEST_DATABASE_URL") {
        let mut c = deadpool_postgres::Config::new();
        c.url = Some(url);
        c
    } else {
        let config = Config::from_env().expect("failed to read config.toml");
        let mut pg = config.pg.clone();
        pg.dbname = Some("group_ironmen_test".to_string());
        pg
    };

    cfg.manager = Some(ManagerConfig {
        recycling_method: RecyclingMethod::Fast,
    });

    cfg.create_pool(None, NoTls)
        .expect("failed to create test pool")
}

/// Set up a clean schema and a test group with members.
/// Returns (pool, group_id).
async fn setup_test_group(pool: &Pool) -> i64 {
    let mut client = pool.get().await.expect("failed to get client");

    // Drop and recreate schema for a clean slate
    client
        .execute("DROP SCHEMA IF EXISTS groupironman CASCADE", &[])
        .await
        .expect("failed to drop schema");
    client
        .execute("CREATE SCHEMA IF NOT EXISTS groupironman", &[])
        .await
        .expect("failed to create schema");

    // Create the groups table (normally created by schema.sql in production)
    client
        .execute(
            r#"CREATE TABLE groupironman.groups(
                group_id BIGSERIAL UNIQUE,
                group_name TEXT NOT NULL,
                group_token_hash CHAR(64) NOT NULL,
                PRIMARY KEY (group_name, group_token_hash)
            )"#,
            &[],
        )
        .await
        .expect("failed to create groups table");

    // Run schema migrations
    db::update_schema(&mut client)
        .await
        .expect("failed to update schema");

    // Create a test group with members using the server's own create_group
    // function (also creates the SHARED_MEMBER row automatically)
    let create_group = CreateGroup {
        name: "test_group".to_string(),
        member_names: vec!["alice".to_string(), "bob".to_string(), "carol".to_string()],
        captcha_response: String::new(),
        token: "test_token".to_string(),
    };
    db::create_group(&mut client, &create_group)
        .await
        .expect("failed to create test group");
    let group_id = db::get_group(&client, "test_group", "test_token")
        .await
        .expect("failed to get test group id");

    group_id
}

#[tokio::test]
async fn alch_blacklist_round_trip() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let client = pool.get().await.expect("failed to get client");

    // A group that never saved a list has none.
    assert_eq!(
        alch_blacklist::get_alch_blacklist(&client, group_id)
            .await
            .unwrap(),
        None
    );

    let entries =
        alch_blacklist::normalize_entries(&["Cannonball".to_string(), " repair kit ".to_string()])
            .unwrap();
    alch_blacklist::set_alch_blacklist(&client, group_id, &entries)
        .await
        .unwrap();
    assert_eq!(
        alch_blacklist::get_alch_blacklist(&client, group_id)
            .await
            .unwrap(),
        Some(vec!["cannonball".to_string(), "repair kit".to_string()])
    );

    // Saving again replaces the list, and an empty list is kept as empty.
    alch_blacklist::set_alch_blacklist(&client, group_id, &[])
        .await
        .unwrap();
    assert_eq!(
        alch_blacklist::get_alch_blacklist(&client, group_id)
            .await
            .unwrap(),
        Some(vec![])
    );

    // Other groups don't see it.
    assert_eq!(
        alch_blacklist::get_alch_blacklist(&client, group_id + 1)
            .await
            .unwrap(),
        None
    );
}
