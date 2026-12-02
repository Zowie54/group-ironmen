use deadpool_postgres::{ManagerConfig, Object, Pool, RecyclingMethod};
use std::env;
use tokio_postgres::NoTls;

use server::config::Config;
use server::db;
use server::item_history;
use server::models::{CreateGroup, GroupMember, SHARED_MEMBER};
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

fn inventory_with(items: &[(i32, i32)]) -> Vec<i32> {
    let mut inv = vec![0; 56];
    for (slot, (id, qty)) in items.iter().enumerate() {
        inv[slot * 2] = *id;
        inv[slot * 2 + 1] = *qty;
    }
    inv
}

fn equipment_with(items: &[(i32, i32)]) -> Vec<i32> {
    let mut eq = vec![0; 28];
    for (slot, (id, qty)) in items.iter().enumerate() {
        eq[slot * 2] = *id;
        eq[slot * 2 + 1] = *qty;
    }
    eq
}

async fn history_for(client: &Object, group_id: i64, item_id: i32) -> Vec<(String, Vec<i64>)> {
    item_history::get_item_history(client, group_id, item_id)
        .await
        .expect("get_item_history failed")
        .into_iter()
        .map(|m| (m.name, m.history.into_iter().map(|p| p.quantity).collect()))
        .collect()
}

const COINS: i32 = 995;
const SHARK: i32 = 385;

#[tokio::test]
async fn test_records_totals_across_containers_and_only_on_change() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let mut client = pool.get().await.unwrap();

    let mut alice = make_member(Some(group_id), "alice");
    alice.inventory = Some(inventory_with(&[(COINS, 100), (SHARK, 1), (SHARK, 1)]));
    alice.bank = Some(vec![COINS, 50, SHARK, 20, 4151, 0]); // 4151 qty 0 = placeholder
    alice.equipment = Some(equipment_with(&[(4151, 1)]));
    let mut bob = make_member(Some(group_id), "bob");
    bob.bank = Some(vec![COINS, 7]);
    apply_updates(&pool, vec![alice, bob]).await;

    let written = item_history::record_item_history(&mut client)
        .await
        .unwrap();
    assert_eq!(written, 4, "alice: coins, shark, whip; bob: coins");

    assert_eq!(
        history_for(&client, group_id, COINS).await,
        vec![
            ("alice".to_string(), vec![150]),
            ("bob".to_string(), vec![7])
        ]
    );
    assert_eq!(
        history_for(&client, group_id, SHARK).await,
        vec![("alice".to_string(), vec![22])]
    );
    assert_eq!(
        history_for(&client, group_id, 4151).await,
        vec![("alice".to_string(), vec![1])],
        "bank placeholders (quantity 0) must not count"
    );

    // Nothing changed: nothing written.
    let written = item_history::record_item_history(&mut client)
        .await
        .unwrap();
    assert_eq!(written, 0);

    // Re-sending identical data is not a change either.
    let mut bob = make_member(Some(group_id), "bob");
    bob.bank = Some(vec![COINS, 7]);
    apply_updates(&pool, vec![bob]).await;
    let written = item_history::record_item_history(&mut client)
        .await
        .unwrap();
    assert_eq!(written, 0);

    // Alice eats both sharks and spends some coins.
    let mut alice = make_member(Some(group_id), "alice");
    alice.inventory = Some(inventory_with(&[(COINS, 40)]));
    apply_updates(&pool, vec![alice]).await;
    let written = item_history::record_item_history(&mut client)
        .await
        .unwrap();
    assert_eq!(written, 2, "coins and sharks changed, whip did not");
    assert_eq!(
        history_for(&client, group_id, COINS).await,
        vec![
            ("alice".to_string(), vec![150, 90]),
            ("bob".to_string(), vec![7])
        ]
    );
    assert_eq!(
        history_for(&client, group_id, SHARK).await,
        vec![("alice".to_string(), vec![22, 20])]
    );

    // Bob's coins leave entirely: a zero row is recorded.
    let mut bob = make_member(Some(group_id), "bob");
    bob.bank = Some(vec![]);
    apply_updates(&pool, vec![bob]).await;
    item_history::record_item_history(&mut client)
        .await
        .unwrap();
    assert_eq!(
        history_for(&client, group_id, COINS).await,
        vec![
            ("alice".to_string(), vec![150, 90]),
            ("bob".to_string(), vec![7, 0])
        ]
    );
}

#[tokio::test]
async fn test_shared_storage_and_deposits_are_recorded() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let mut client = pool.get().await.unwrap();

    let mut carol = make_member(Some(group_id), "carol");
    carol.shared_bank = Some(vec![SHARK, 300]);
    carol.bank = Some(vec![SHARK, 5]);
    apply_updates(&pool, vec![carol]).await;

    // Deposit box adds to the member bank through the batcher's side effect.
    let mut carol = make_member(Some(group_id), "carol");
    carol.deposited = Some(vec![SHARK, 3]);
    apply_updates(&pool, vec![carol]).await;

    item_history::record_item_history(&mut client)
        .await
        .unwrap();
    assert_eq!(
        history_for(&client, group_id, SHARK).await,
        vec![
            (SHARED_MEMBER.to_string(), vec![300]),
            ("carol".to_string(), vec![8]),
        ]
    );
}

#[tokio::test]
async fn test_history_is_scoped_to_group_and_deleted_with_member() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let mut client = pool.get().await.unwrap();

    let other = CreateGroup {
        name: "other_group".to_string(),
        member_names: vec!["alice".to_string()],
        captcha_response: String::new(),
        token: "other_token".to_string(),
    };
    db::create_group(&mut client, &other).await.unwrap();
    let other_id = db::get_group(&client, "other_group", "other_token")
        .await
        .unwrap();

    let mut a1 = make_member(Some(group_id), "alice");
    a1.bank = Some(vec![COINS, 1]);
    let mut a2 = make_member(Some(other_id), "alice");
    a2.bank = Some(vec![COINS, 999]);
    apply_updates(&pool, vec![a1, a2]).await;
    item_history::record_item_history(&mut client)
        .await
        .unwrap();

    assert_eq!(
        history_for(&client, group_id, COINS).await,
        vec![("alice".to_string(), vec![1])]
    );
    assert_eq!(
        history_for(&client, other_id, COINS).await,
        vec![("alice".to_string(), vec![999])]
    );

    db::delete_group_member(&mut client, group_id, "alice")
        .await
        .unwrap();
    assert!(history_for(&client, group_id, COINS).await.is_empty());
    assert_eq!(history_for(&client, other_id, COINS).await.len(), 1);
}

#[tokio::test]
async fn test_retention_keeps_last_point_per_bucket() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let mut client = pool.get().await.unwrap();
    let member_id = db::get_member_id(&client, group_id, "alice").await.unwrap();

    // 10 days old: three points in one hour, one in the next hour.
    // 90 days old: three points across one day, in different hours.
    // Recent: two points in one hour, which must be left alone.
    client
        .batch_execute(&format!(
            r#"
INSERT INTO groupironman.item_history (member_id, item_id, time, quantity) VALUES
  ({m}, {c}, date_trunc('hour', NOW() - interval '10 days') + interval '5 minutes', 1),
  ({m}, {c}, date_trunc('hour', NOW() - interval '10 days') + interval '10 minutes', 2),
  ({m}, {c}, date_trunc('hour', NOW() - interval '10 days') + interval '50 minutes', 3),
  ({m}, {c}, date_trunc('hour', NOW() - interval '10 days') + interval '70 minutes', 4),
  ({m}, {c}, date_trunc('day', NOW() - interval '90 days') + interval '1 hour', 10),
  ({m}, {c}, date_trunc('day', NOW() - interval '90 days') + interval '5 hours', 11),
  ({m}, {c}, date_trunc('day', NOW() - interval '90 days') + interval '23 hours', 12),
  ({m}, {c}, NOW() - interval '2 minutes', 20),
  ({m}, {c}, NOW() - interval '1 minute', 21)
"#,
            m = member_id,
            c = COINS
        ))
        .await
        .unwrap();

    let deleted = item_history::apply_item_history_retention(&mut client)
        .await
        .unwrap();
    assert_eq!(deleted, 4);
    assert_eq!(
        history_for(&client, group_id, COINS).await,
        vec![("alice".to_string(), vec![12, 3, 4, 20, 21])]
    );
}

#[tokio::test]
async fn test_group_items_history_gives_start_totals_and_later_changes() {
    let _guard = TEST_MUTEX.lock().await;
    let pool = create_test_pool().await;
    let group_id = setup_test_group(&pool).await;
    let client = pool.get().await.unwrap();
    let alice = db::get_member_id(&client, group_id, "alice").await.unwrap();
    let shared = db::get_member_id(&client, group_id, SHARED_MEMBER)
        .await
        .unwrap();

    // Before the window: alice had 100 coins then 150, and 5 sharks that she
    // ate (0). Inside the window: two recorder runs for alice, one for
    // group storage.
    client
        .batch_execute(&format!(
            r#"
INSERT INTO groupironman.item_history (member_id, item_id, time, quantity) VALUES
  ({a}, {c}, NOW() - interval '3 days', 100),
  ({a}, {c}, NOW() - interval '2 days', 150),
  ({a}, {s}, NOW() - interval '3 days', 5),
  ({a}, {s}, NOW() - interval '2 days', 0),
  ({a}, {c}, date_trunc('minute', NOW()) - interval '10 hours', 200),
  ({a}, {s}, date_trunc('minute', NOW()) - interval '10 hours', 3),
  ({a}, {c}, date_trunc('minute', NOW()) - interval '1 hour', 0),
  ({sh}, 4151, NOW() - interval '30 minutes', 1)
"#,
            a = alice,
            sh = shared,
            c = COINS,
            s = SHARK
        ))
        .await
        .unwrap();

    let since = chrono::Utc::now() - chrono::Duration::days(1);
    let history = item_history::get_group_items_history(&client, group_id, since)
        .await
        .unwrap();
    assert_eq!(history.since, since);

    let names: Vec<&str> = history.members.iter().map(|m| m.name.as_str()).collect();
    assert_eq!(names, vec![SHARED_MEMBER, "alice"]);

    let a = &history.members[1];
    assert_eq!(
        a.start,
        vec![COINS as i64, 150],
        "sharks were at 0 at the start"
    );
    let changes: Vec<Vec<i64>> = a.changes.iter().map(|c| c.items.clone()).collect();
    assert_eq!(
        changes,
        vec![
            vec![SHARK as i64, 3, COINS as i64, 200],
            vec![COINS as i64, 0]
        ],
        "one change set per recorder run, items sorted by id"
    );

    let sh = &history.members[0];
    assert!(sh.start.is_empty());
    assert_eq!(sh.changes.len(), 1);
    assert_eq!(sh.changes[0].items, vec![4151, 1]);
}
