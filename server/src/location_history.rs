//! Member location history.
//!
//! The plugin sends each member's position (x, y, plane) about once a second,
//! and the server only keeps the latest one. This module samples those
//! positions into `groupironman.location_history` so the map can show where a
//! member has been, as a trail or a heatmap.
//!
//! Storage strategy (same shape as `item_history`):
//! * A recorder runs every `RECORD_INTERVAL`. It only looks at members whose
//!   coordinates changed since the previous run, and only writes a row when
//!   the position differs from the last recorded one. A member standing still
//!   or logged out writes nothing. So the history is a step series: a position
//!   holds until the next row.
//! * `location_latest` keeps the last recorded position per member so change
//!   detection doesn't have to scan the history table.
//! * Retention downsamples old rows: after `MINUTELY_AFTER` only the last row
//!   in each minute is kept, and after `TEN_MINUTELY_AFTER` only the last row
//!   in each 10 minute bucket. That bounds an always-online member to about
//!   8,640 rows a day for the newest days and 144 rows a day after that.
//!
//! The recorder reads the `members` table, so it never touches the update
//! batcher's write path. `@SHARED` never has coordinates, so it is skipped.

use crate::error::ApiError;
use crate::models::{MemberLocationHistory, SHARED_MEMBER};
use chrono::{DateTime, Utc};
use deadpool_postgres::{Client, Pool};
use std::collections::HashMap;
use std::time::Duration;
use tokio::{task, time};

/// How often positions are sampled. Moves within one interval collapse into
/// the last position seen. 10s is about 30 tiles when running.
pub const RECORD_INTERVAL: Duration = Duration::from_secs(10);
/// Run retention once every this many recorder runs (360 * 10s = hourly).
const RETENTION_EVERY_N_RUNS: u32 = 360;
const MINUTELY_AFTER: &str = "3 days";
const TEN_MINUTELY_AFTER: &str = "30 days";
/// Longest time range one request may ask for.
pub const MAX_QUERY_RANGE_DAYS: i64 = 366;

pub async fn migrate(client: &mut Client) -> Result<(), ApiError> {
    if crate::db::has_migration_run(client, "add_location_history").await? {
        return Ok(());
    }

    let transaction = client.transaction().await?;
    transaction
        .batch_execute(
            r#"
CREATE TABLE IF NOT EXISTS groupironman.location_history (
    member_id BIGINT NOT NULL REFERENCES groupironman.members(member_id) ON DELETE CASCADE,
    time TIMESTAMPTZ NOT NULL,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    plane SMALLINT NOT NULL,
    PRIMARY KEY (member_id, time)
);

CREATE TABLE IF NOT EXISTS groupironman.location_latest (
    member_id BIGINT PRIMARY KEY REFERENCES groupironman.members(member_id) ON DELETE CASCADE,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    plane SMALLINT NOT NULL
);

INSERT INTO groupironman.aggregation_info (type) VALUES ('locations')
ON CONFLICT (type) DO NOTHING;
"#,
        )
        .await?;
    crate::db::commit_migration(&transaction, "add_location_history").await?;
    transaction.commit().await?;
    Ok(())
}

const RECORD_SQL: &str = r#"
WITH changed AS (
  SELECT member_id, coordinates[1] AS x, coordinates[2] AS y, coordinates[3]::SMALLINT AS plane
  FROM groupironman.members
  WHERE coordinates_last_update >= $1
    AND cardinality(coordinates) >= 3
    AND member_name <> $3
),
moved AS (
  SELECT c.member_id, c.x, c.y, c.plane
  FROM changed c
  LEFT JOIN groupironman.location_latest l ON l.member_id = c.member_id
  WHERE l.member_id IS NULL OR (l.x, l.y, l.plane) IS DISTINCT FROM (c.x, c.y, c.plane)
),
history AS (
  INSERT INTO groupironman.location_history (member_id, time, x, y, plane)
  SELECT member_id, $2, x, y, plane FROM moved
  ON CONFLICT (member_id, time) DO UPDATE SET x = excluded.x, y = excluded.y, plane = excluded.plane
  RETURNING 1
),
latest AS (
  INSERT INTO groupironman.location_latest (member_id, x, y, plane)
  SELECT member_id, x, y, plane FROM moved
  ON CONFLICT (member_id) DO UPDATE SET x = excluded.x, y = excluded.y, plane = excluded.plane
  RETURNING 1
)
SELECT (SELECT COUNT(*) FROM history) AS history_rows
"#;

/// Record the position of every member who moved since the last run.
/// Returns the number of history rows written.
pub async fn record_location_history(client: &mut Client) -> Result<i64, ApiError> {
    let transaction = client.transaction().await?;

    let last_run: DateTime<Utc> = transaction
        .query_one(
            "SELECT last_aggregation FROM groupironman.aggregation_info WHERE type='locations' FOR UPDATE",
            &[],
        )
        .await?
        .try_get(0)?;
    let now: DateTime<Utc> = transaction
        .query_one("SELECT NOW()", &[])
        .await?
        .try_get(0)?;

    // Same small look-back as item history, for updates that got their
    // timestamp before our previous run but committed after it. Re-reading a
    // member is harmless: an unchanged position writes nothing.
    let since = last_run - chrono::Duration::seconds(5);

    let stmt = transaction.prepare_cached(RECORD_SQL).await?;
    let rows_written: i64 = transaction
        .query_one(&stmt, &[&since, &now, &SHARED_MEMBER])
        .await?
        .try_get(0)?;

    transaction
        .execute(
            "UPDATE groupironman.aggregation_info SET last_aggregation=$1 WHERE type='locations'",
            &[&now],
        )
        .await?;
    transaction.commit().await?;

    Ok(rows_written)
}

/// Downsample old history. Keeps the last row in each minute for rows older
/// than MINUTELY_AFTER, and the last row in each 10 minutes for rows older
/// than TEN_MINUTELY_AFTER.
pub async fn apply_location_history_retention(client: &mut Client) -> Result<u64, ApiError> {
    let mut deleted = 0;
    // bucket expression: seconds since epoch divided by the bucket size.
    for (bucket_seconds, older_than) in [(60, MINUTELY_AFTER), (600, TEN_MINUTELY_AFTER)] {
        let sql = format!(
            r#"
DELETE FROM groupironman.location_history h
WHERE h.time < NOW() - interval '{older_than}'
  AND EXISTS (
    SELECT 1 FROM groupironman.location_history newer
    WHERE newer.member_id = h.member_id
      AND newer.time > h.time
      AND newer.time < h.time + interval '{bucket_seconds} seconds'
      AND floor(extract(epoch FROM newer.time) / {bucket_seconds})
        = floor(extract(epoch FROM h.time) / {bucket_seconds})
  )
"#
        );
        deleted += client.execute(&sql, &[]).await?;
    }
    Ok(deleted)
}

pub fn start_location_history_recorder(db_pool: Pool) {
    task::spawn(async move {
        let mut interval = time::interval(RECORD_INTERVAL);
        interval.set_missed_tick_behavior(time::MissedTickBehavior::Delay);
        let mut runs: u32 = 0;

        loop {
            interval.tick().await;

            let mut client = match db_pool.get().await {
                Ok(client) => client,
                Err(err) => {
                    log::error!("Location history: failed to get db client: {}", err);
                    continue;
                }
            };

            match record_location_history(&mut client).await {
                Ok(rows) => {
                    if rows > 0 {
                        log::debug!("Location history: recorded {} positions", rows);
                    }
                }
                Err(err) => log::error!("Location history: failed to record: {}", err),
            }

            if runs.is_multiple_of(RETENTION_EVERY_N_RUNS) {
                match apply_location_history_retention(&mut client).await {
                    Ok(deleted) => {
                        if deleted > 0 {
                            log::info!("Location history: downsampled {} old rows", deleted);
                        }
                    }
                    Err(err) => {
                        log::error!("Location history: failed to apply retention: {}", err)
                    }
                }
            }
            runs = runs.wrapping_add(1);
        }
    });
}

/// Location history of a group's members between `from` and `to`. With
/// `member` set, only that member. The position each member
/// was at when the range starts is included as the first point, so a trail or
/// heatmap starts where the member actually was.
pub async fn get_location_history(
    client: &Client,
    group_id: i64,
    member: Option<&str>,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
) -> Result<Vec<MemberLocationHistory>, ApiError> {
    let stmt = client
        .prepare_cached(
            r#"
WITH group_members AS (
  SELECT member_id, member_name
  FROM groupironman.members
  WHERE group_id = $1 AND member_name <> $5
    AND ($2::TEXT IS NULL OR member_name = $2::TEXT)
),
start_points AS (
  SELECT m.member_name, s.time, s.x, s.y, s.plane
  FROM group_members m
  CROSS JOIN LATERAL (
    SELECT h.time, h.x, h.y, h.plane
    FROM groupironman.location_history h
    WHERE h.member_id = m.member_id AND h.time <= $3
    ORDER BY h.time DESC
    LIMIT 1
  ) s
),
range_points AS (
  SELECT m.member_name, h.time, h.x, h.y, h.plane
  FROM groupironman.location_history h
  JOIN group_members m ON m.member_id = h.member_id
  WHERE h.time > $3 AND h.time <= $4
)
SELECT member_name, time, x, y, plane FROM start_points
UNION ALL
SELECT member_name, time, x, y, plane FROM range_points
ORDER BY member_name, time
"#,
        )
        .await?;
    let rows = client
        .query(&stmt, &[&group_id, &member, &from, &to, &SHARED_MEMBER])
        .await?;

    let mut order: Vec<String> = Vec::new();
    let mut by_member: HashMap<String, Vec<[i64; 4]>> = HashMap::new();
    for row in rows {
        let name: String = row.try_get("member_name")?;
        let time: DateTime<Utc> = row.try_get("time")?;
        let x: i32 = row.try_get("x")?;
        let y: i32 = row.try_get("y")?;
        let plane: i16 = row.try_get("plane")?;
        if !by_member.contains_key(&name) {
            order.push(name.clone());
        }
        by_member.entry(name).or_default().push([
            time.timestamp(),
            x as i64,
            y as i64,
            plane as i64,
        ]);
    }

    Ok(order
        .into_iter()
        .map(|name| {
            let history = by_member.remove(&name).unwrap_or_default();
            MemberLocationHistory { name, history }
        })
        .collect())
}
