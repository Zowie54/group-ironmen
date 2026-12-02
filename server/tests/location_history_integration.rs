use deadpool_postgres::{ManagerConfig, Object, Pool, RecyclingMethod};
use std::env;
use tokio_postgres::NoTls;

use server::config::Config;
use server::db;
use server::location_history;
use server::models::{CreateGroup, GroupMember};
use server::update_batcher;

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

fn make_member(group_id: Option<i64>, name: &str) -> GroupMember {
    GroupMember {
        group_id,
        name: name.to_string(),
        stats: None,
        coordinates: None,
        skills: None,
        quests: None,
        inventory: None,
        equipment: None,
        bank: None,
        shared_bank: None,
        rune_pouch: None,
        interacting: None,
        seed_vault: None,
        deposited: None,
        diary_vars: None,
        collection_log_v2: None,
        potion_storage: None,
        last_updated: None,
    }
}

/// Spawn a background worker for testing and return the sender and notification receiver.
fn spawn_worker(
    pool: &Pool,
) -> (
    tokio::sync::mpsc::Sender<GroupMember>,
    tokio::sync::mpsc::Receiver<()>,
) {
    let (tx, rx) = tokio::sync::mpsc::channel::<GroupMember>(10000);
    let (notify_tx, notify_rx) = tokio::sync::mpsc::channel::<()>(16);
    let worker_pool = pool.clone();
    tokio::spawn(async move {
        update_batcher::background_worker(worker_pool, rx, Some(notify_tx)).await;
    });
    (tx, notify_rx)
}

/// Send updates through the real batcher and wait for them to land.
async fn apply_updates(pool: &Pool, updates: Vec<GroupMember>) {
    let (tx, mut notify_rx) = spawn_worker(pool);
    for u in updates {
        tx.send(u).await.expect("failed to send update");
    }
    notify_rx.recv().await.expect("worker should process batch");
    drop(tx);
}

async fn member_id(client: &Object, group_id: i64, name: &str) -> i64 {
    client
        .query_one(
            "SELECT member_id FROM groupironman.members WHERE group_id=$1 AND member_name=$2",
            &[&group_id, &name],
        )
        .await
        .unwrap()
        .get(0)
}

fn at(group_id: i64, name: &str, x: i32, y: i32, plane: i32) -> GroupMember {
    let mut m = make_member(Some(group_id), name);
    // The plugin sends a 4th "on boat" flag; it is accepted but not recorded.
    m.coordinates = Some(vec![x, y, plane, 0]);
    m
}

async fn positions(
    client: &Object,
    group_id: i64,
    member: Option<&str>,
) -> Vec<(String, Vec<[i64; 3]>)> {
    let to = chrono::Utc::now() + chrono::Duration::seconds(1);
    let from = to - chrono::Duration::days(400);
    location_history::get_location_history(client, group_id, member, from, to)
        .await
        .expect("get_location_history failed")
        .into_iter()
        .map(|m| {
            (
                m.name,
                m.history.into_iter().map(|p| [p[1], p[2], p[3]]).collect(),
            )
        })
        .collect()
}

#[tokio::test]
async fn test_records_only_when_a_member_moves() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let mut client = pool.get().await.unwrap();

    apply_updates(
        &pool,
        vec![
            at(group_id, "alice", 3200, 3200, 0),
            at(group_id, "bob", 3100, 3100, 1),
        ],
    )
    .await;
    assert_eq!(
        location_history::record_location_history(&mut client)
            .await
            .unwrap(),
        2
    );

    // Nothing changed: nothing written.
    assert_eq!(
        location_history::record_location_history(&mut client)
            .await
            .unwrap(),
        0
    );

    // Alice moves, bob re-sends the same position (no change in members, so
    // even the trigger timestamp stays put).
    apply_updates(
        &pool,
        vec![
            at(group_id, "alice", 3201, 3200, 0),
            at(group_id, "bob", 3100, 3100, 1),
        ],
    )
    .await;
    assert_eq!(
        location_history::record_location_history(&mut client)
            .await
            .unwrap(),
        1
    );

    // Same x/y on another floor counts as a move.
    apply_updates(&pool, vec![at(group_id, "alice", 3201, 3200, 1)]).await;
    assert_eq!(
        location_history::record_location_history(&mut client)
            .await
            .unwrap(),
        1
    );

    assert_eq!(
        positions(&client, group_id, None).await,
        vec![
            (
                "alice".to_string(),
                vec![[3200, 3200, 0], [3201, 3200, 0], [3201, 3200, 1]]
            ),
            ("bob".to_string(), vec![[3100, 3100, 1]]),
        ]
    );
    assert_eq!(
        positions(&client, group_id, Some("bob")).await,
        vec![("bob".to_string(), vec![[3100, 3100, 1]])]
    );
    assert!(positions(&client, group_id, Some("nobody"))
        .await
        .is_empty());
}

#[tokio::test]
async fn test_range_starts_at_the_position_held_when_it_begins() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let client = pool.get().await.unwrap();
    let alice = member_id(&client, group_id, "alice").await;

    client
        .batch_execute(&format!(
            r#"
INSERT INTO groupironman.location_history (member_id, time, x, y, plane) VALUES
  ({alice}, '2026-11-01T00:00:00Z', 1, 1, 0),
  ({alice}, '2026-11-01T10:00:00Z', 2, 2, 0),
  ({alice}, '2026-11-01T12:00:00Z', 3, 3, 0),
  ({alice}, '2026-11-01T14:00:00Z', 4, 4, 0);
"#
        ))
        .await
        .unwrap();

    let parse = |s: &str| s.parse::<chrono::DateTime<chrono::Utc>>().unwrap();
    let history = location_history::get_location_history(
        &client,
        group_id,
        Some("alice"),
        parse("2026-11-01T11:00:00Z"),
        parse("2026-11-01T13:00:00Z"),
    )
    .await
    .unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(
        history[0].history,
        vec![
            [parse("2026-11-01T10:00:00Z").timestamp(), 2, 2, 0],
            [parse("2026-11-01T12:00:00Z").timestamp(), 3, 3, 0],
        ]
    );
}

#[tokio::test]
async fn test_retention_keeps_last_point_per_bucket() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let mut client = pool.get().await.unwrap();
    let alice = member_id(&client, group_id, "alice").await;

    client
        .batch_execute(&format!(
            r#"
INSERT INTO groupironman.location_history (member_id, time, x, y, plane) VALUES
  -- 40 days old: 10 minute buckets. Keeps :09:50 and :15:00.
  ({alice}, date_trunc('hour', NOW() - interval '40 days') + interval '0 seconds', 1, 0, 0),
  ({alice}, date_trunc('hour', NOW() - interval '40 days') + interval '9 minutes 50 seconds', 2, 0, 0),
  ({alice}, date_trunc('hour', NOW() - interval '40 days') + interval '15 minutes', 3, 0, 0),
  -- 10 days old: 1 minute buckets. Keeps :00:50 and :01:10.
  ({alice}, date_trunc('hour', NOW() - interval '10 days') + interval '0 seconds', 4, 0, 0),
  ({alice}, date_trunc('hour', NOW() - interval '10 days') + interval '50 seconds', 5, 0, 0),
  ({alice}, date_trunc('hour', NOW() - interval '10 days') + interval '70 seconds', 6, 0, 0),
  -- 1 hour old: untouched.
  ({alice}, NOW() - interval '1 hour', 7, 0, 0),
  ({alice}, NOW() - interval '1 hour' + interval '10 seconds', 8, 0, 0);
"#
        ))
        .await
        .unwrap();

    let deleted = location_history::apply_location_history_retention(&mut client)
        .await
        .unwrap();
    assert_eq!(deleted, 2);

    let xs: Vec<i32> = client
        .query(
            "SELECT x FROM groupironman.location_history WHERE member_id=$1 ORDER BY time",
            &[&alice],
        )
        .await
        .unwrap()
        .iter()
        .map(|r| r.get(0))
        .collect();
    assert_eq!(xs, vec![2, 3, 5, 6, 7, 8]);
}

#[tokio::test]
async fn test_history_is_deleted_with_the_member() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let mut client = pool.get().await.unwrap();

    apply_updates(&pool, vec![at(group_id, "carol", 3000, 3000, 0)]).await;
    location_history::record_location_history(&mut client)
        .await
        .unwrap();
    db::delete_group_member(&mut client, group_id, "carol")
        .await
        .unwrap();

    let count: i64 = client
        .query_one("SELECT COUNT(*) FROM groupironman.location_history", &[])
        .await
        .unwrap()
        .get(0);
    assert_eq!(count, 0);
}
