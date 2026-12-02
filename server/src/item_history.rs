//! Item quantity history.
//!
//! The rest of the server only stores the *current* contents of each member's
//! containers. This module periodically snapshots per-member item totals into
//! `groupironman.item_history` so the site can chart how many of an item the
//! group had over time.
//!
//! Storage strategy:
//! * A recorder runs every `RECORD_INTERVAL`. It only looks at members whose
//!   item containers changed since the previous run, and it only writes a row
//!   for an (member, item) pair whose total quantity actually changed. When an
//!   item leaves a member entirely, a row with quantity 0 is written. So the
//!   history is a step series: a value holds until the next row.
//! * `item_quantities_latest` keeps the last recorded total per (member, item)
//!   so change detection doesn't have to scan the history table.
//! * Retention downsamples old rows: after `HOURLY_AFTER` only the last row in
//!   each hour is kept, and after `DAILY_AFTER` only the last row in each day.
//!
//! The recorder reads the `members` table, so it never touches the update
//! batcher's write path. The group's shared storage is the `@SHARED` member's
//! bank, so it gets its own series like any other member.

use crate::error::ApiError;
use crate::models::{
    GroupItemsHistory, ItemChangeSet, ItemHistoryPoint, MemberItemHistory, MemberItemsHistory,
};
use chrono::{DateTime, Utc};
use deadpool_postgres::{Client, Pool};
use std::collections::HashMap;
use std::time::Duration;
use tokio::{task, time};

/// How often item totals are snapshotted. Changes within one interval
/// collapse into one point.
pub const RECORD_INTERVAL: Duration = Duration::from_secs(300);
/// Run retention once every this many recorder runs (12 * 5 min = hourly).
const RETENTION_EVERY_N_RUNS: u32 = 12;
const HOURLY_AFTER: &str = "7 days";
const DAILY_AFTER: &str = "60 days";

pub async fn migrate(client: &mut Client) -> Result<(), ApiError> {
    if crate::db::has_migration_run(client, "add_item_history").await? {
        return Ok(());
    }

    let transaction = client.transaction().await?;
    transaction
        .batch_execute(
            r#"
CREATE TABLE IF NOT EXISTS groupironman.item_history (
    member_id BIGINT NOT NULL REFERENCES groupironman.members(member_id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL,
    time TIMESTAMPTZ NOT NULL,
    quantity BIGINT NOT NULL,
    PRIMARY KEY (member_id, item_id, time)
);

CREATE TABLE IF NOT EXISTS groupironman.item_quantities_latest (
    member_id BIGINT NOT NULL REFERENCES groupironman.members(member_id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL,
    quantity BIGINT NOT NULL,
    PRIMARY KEY (member_id, item_id)
);

INSERT INTO groupironman.aggregation_info (type) VALUES ('items')
ON CONFLICT (type) DO NOTHING;
"#,
        )
        .await?;
    crate::db::commit_migration(&transaction, "add_item_history").await?;
    transaction.commit().await?;
    Ok(())
}

/// Item containers that count toward a member's total. This matches the
/// containers the items page sums (`memberInventoryFields` in the site).
/// Potion storage is left out because the site shows it as doses on separate
/// cards.
const RECORD_SQL: &str = r#"
WITH changed AS (
  SELECT member_id, inventory, equipment, bank, rune_pouch, seed_vault
  FROM groupironman.members
  WHERE GREATEST(inventory_last_update, equipment_last_update, bank_last_update,
                 rune_pouch_last_update, seed_vault_last_update) >= $1
),
pairs AS (
  SELECT c.member_id, src.arr[2 * i - 1] AS item_id, src.arr[2 * i]::BIGINT AS quantity
  FROM changed c
  CROSS JOIN LATERAL (VALUES (c.inventory), (c.equipment), (c.bank), (c.rune_pouch), (c.seed_vault)) AS src(arr)
  CROSS JOIN LATERAL generate_series(1, COALESCE(cardinality(src.arr), 0) / 2) AS i
),
totals AS (
  SELECT member_id, item_id, SUM(quantity)::BIGINT AS quantity
  FROM pairs
  WHERE item_id > 0 AND quantity > 0
  GROUP BY member_id, item_id
),
previous AS (
  SELECT l.member_id, l.item_id, l.quantity
  FROM groupironman.item_quantities_latest l
  JOIN changed c ON c.member_id = l.member_id
),
diff AS (
  SELECT COALESCE(t.member_id, p.member_id) AS member_id,
         COALESCE(t.item_id, p.item_id) AS item_id,
         COALESCE(t.quantity, 0) AS quantity
  FROM totals t
  FULL OUTER JOIN previous p ON t.member_id = p.member_id AND t.item_id = p.item_id
  WHERE t.quantity IS DISTINCT FROM p.quantity
),
history AS (
  INSERT INTO groupironman.item_history (member_id, item_id, time, quantity)
  SELECT member_id, item_id, $2, quantity FROM diff
  ON CONFLICT (member_id, item_id, time) DO UPDATE SET quantity = excluded.quantity
  RETURNING 1
),
removed AS (
  DELETE FROM groupironman.item_quantities_latest l
  USING diff d
  WHERE l.member_id = d.member_id AND l.item_id = d.item_id AND d.quantity = 0
  RETURNING 1
),
upserted AS (
  INSERT INTO groupironman.item_quantities_latest (member_id, item_id, quantity)
  SELECT member_id, item_id, quantity FROM diff WHERE quantity > 0
  ON CONFLICT (member_id, item_id) DO UPDATE SET quantity = excluded.quantity
  RETURNING 1
)
SELECT (SELECT COUNT(*) FROM history) AS history_rows
"#;

/// Record a snapshot of every member whose items changed since the last run.
/// Returns the number of history rows written.
pub async fn record_item_history(client: &mut Client) -> Result<i64, ApiError> {
    let transaction = client.transaction().await?;

    // FOR UPDATE keeps two recorders (e.g. two server processes) from
    // interleaving.
    let last_run: DateTime<Utc> = transaction
        .query_one(
            "SELECT last_aggregation FROM groupironman.aggregation_info WHERE type='items' FOR UPDATE",
            &[],
        )
        .await?
        .try_get(0)?;
    let now: DateTime<Utc> = transaction
        .query_one("SELECT NOW()", &[])
        .await?
        .try_get(0)?;

    // Look back a little before the previous run. A member update can get its
    // *_last_update timestamp before our previous run started but commit after
    // it read the table. Reprocessing is harmless because only changed totals
    // are written.
    let since = last_run - chrono::Duration::minutes(1);

    let stmt = transaction.prepare_cached(RECORD_SQL).await?;
    let rows_written: i64 = transaction
        .query_one(&stmt, &[&since, &now])
        .await?
        .try_get(0)?;

    transaction
        .execute(
            "UPDATE groupironman.aggregation_info SET last_aggregation=$1 WHERE type='items'",
            &[&now],
        )
        .await?;
    transaction.commit().await?;

    Ok(rows_written)
}

/// Downsample old history. Keeps the last row in each hour for rows older
/// than HOURLY_AFTER, and the last row in each day for rows older than
/// DAILY_AFTER. Because the series is step-shaped, keeping the last row in a
/// bucket keeps the value correct at every bucket boundary.
pub async fn apply_item_history_retention(client: &mut Client) -> Result<u64, ApiError> {
    let mut deleted = 0;
    for (bucket, older_than) in [("hour", HOURLY_AFTER), ("day", DAILY_AFTER)] {
        let sql = format!(
            r#"
DELETE FROM groupironman.item_history h
WHERE h.time < NOW() - interval '{older_than}'
  AND EXISTS (
    SELECT 1 FROM groupironman.item_history newer
    WHERE newer.member_id = h.member_id
      AND newer.item_id = h.item_id
      AND newer.time > h.time
      AND date_trunc('{bucket}', newer.time) = date_trunc('{bucket}', h.time)
  )
"#
        );
        deleted += client.execute(&sql, &[]).await?;
    }
    Ok(deleted)
}

pub fn start_item_history_recorder(db_pool: Pool) {
    task::spawn(async move {
        let mut interval = time::interval(RECORD_INTERVAL);
        let mut runs: u32 = 0;

        loop {
            interval.tick().await;

            let mut client = match db_pool.get().await {
                Ok(client) => client,
                Err(err) => {
                    log::error!("Item history: failed to get db client: {}", err);
                    continue;
                }
            };

            match record_item_history(&mut client).await {
                Ok(rows) => log::info!("Item history: recorded {} changes", rows),
                Err(err) => log::error!("Item history: failed to record: {}", err),
            }

            if runs.is_multiple_of(RETENTION_EVERY_N_RUNS) {
                match apply_item_history_retention(&mut client).await {
                    Ok(deleted) => {
                        if deleted > 0 {
                            log::info!("Item history: downsampled {} old rows", deleted);
                        }
                    }
                    Err(err) => log::error!("Item history: failed to apply retention: {}", err),
                }
            }
            runs = runs.wrapping_add(1);
        }
    });
}

/// History of one item for every member of a group (including `@SHARED`).
/// Members with no recorded history for the item are left out.
pub async fn get_item_history(
    client: &Client,
    group_id: i64,
    item_id: i32,
) -> Result<Vec<MemberItemHistory>, ApiError> {
    let stmt = client
        .prepare_cached(
            r#"
SELECT m.member_name, h.time, h.quantity
FROM groupironman.item_history h
JOIN groupironman.members m ON m.member_id = h.member_id
WHERE m.group_id = $1 AND h.item_id = $2
ORDER BY m.member_name, h.time
"#,
        )
        .await?;
    let rows = client.query(&stmt, &[&group_id, &item_id]).await?;

    let mut order: Vec<String> = Vec::new();
    let mut by_member: HashMap<String, Vec<ItemHistoryPoint>> = HashMap::new();
    for row in rows {
        let name: String = row.try_get("member_name")?;
        let point = ItemHistoryPoint {
            time: row.try_get("time")?,
            quantity: row.try_get("quantity")?,
        };
        if !by_member.contains_key(&name) {
            order.push(name.clone());
        }
        by_member.entry(name).or_default().push(point);
    }

    Ok(order
        .into_iter()
        .map(|name| {
            let history = by_member.remove(&name).unwrap_or_default();
            MemberItemHistory { name, history }
        })
        .collect())
}

/// Every item total of every member of a group (including `@SHARED`) from
/// `since` until now. Used by the wealth graphs, which price the items on the
/// client. Each member gets the totals they held at `since` plus every change
/// after it, grouped by recorder run. Members with no history are left out.
pub async fn get_group_items_history(
    client: &Client,
    group_id: i64,
    since: DateTime<Utc>,
) -> Result<GroupItemsHistory, ApiError> {
    // The history is a step series, so the total at `since` is the newest row
    // at or before it. The primary key (member_id, item_id, time) serves the
    // DISTINCT ON.
    let start_stmt = client
        .prepare_cached(
            r#"
SELECT member_name, item_id, quantity FROM (
  SELECT DISTINCT ON (h.member_id, h.item_id) m.member_name, h.item_id, h.quantity
  FROM groupironman.item_history h
  JOIN groupironman.members m ON m.member_id = h.member_id
  WHERE m.group_id = $1 AND h.time <= $2
  ORDER BY h.member_id, h.item_id, h.time DESC
) latest
WHERE quantity > 0
ORDER BY member_name, item_id
"#,
        )
        .await?;
    let changes_stmt = client
        .prepare_cached(
            r#"
SELECT m.member_name, h.time, h.item_id, h.quantity
FROM groupironman.item_history h
JOIN groupironman.members m ON m.member_id = h.member_id
WHERE m.group_id = $1 AND h.time > $2
ORDER BY m.member_name, h.time, h.item_id
"#,
        )
        .await?;

    let start_rows = client.query(&start_stmt, &[&group_id, &since]).await?;
    let change_rows = client.query(&changes_stmt, &[&group_id, &since]).await?;

    let mut order: Vec<String> = Vec::new();
    let mut by_member: HashMap<String, MemberItemsHistory> = HashMap::new();
    for row in start_rows {
        let member = member_entry(&mut order, &mut by_member, row.try_get("member_name")?);
        let item_id: i32 = row.try_get("item_id")?;
        member.start.push(item_id as i64);
        member.start.push(row.try_get("quantity")?);
    }
    for row in change_rows {
        let member = member_entry(&mut order, &mut by_member, row.try_get("member_name")?);
        let time: DateTime<Utc> = row.try_get("time")?;
        let item_id: i32 = row.try_get("item_id")?;
        let quantity: i64 = row.try_get("quantity")?;
        match member.changes.last_mut() {
            Some(set) if set.time == time => {
                set.items.push(item_id as i64);
                set.items.push(quantity);
            }
            _ => member.changes.push(ItemChangeSet {
                time,
                items: vec![item_id as i64, quantity],
            }),
        }
    }

    order.sort();
    let members = order
        .into_iter()
        .filter_map(|name| by_member.remove(&name))
        .collect();
    Ok(GroupItemsHistory { since, members })
}

fn member_entry<'a>(
    order: &mut Vec<String>,
    by_member: &'a mut HashMap<String, MemberItemsHistory>,
    name: String,
) -> &'a mut MemberItemsHistory {
    by_member.entry(name.clone()).or_insert_with(|| {
        order.push(name.clone());
        MemberItemsHistory {
            name,
            start: Vec::new(),
            changes: Vec::new(),
        }
    })
}
