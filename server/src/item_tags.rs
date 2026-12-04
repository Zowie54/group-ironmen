//! Item tags the group makes itself ("keep for Inferno", "sell"...): named
//! lists of item ids, one set per group, edited from the Items page.

use crate::error::ApiError;
use deadpool_postgres::Client;
use serde::{Deserialize, Serialize};

pub const MAX_TAGS: i64 = 100;
pub const MAX_NAME_LENGTH: usize = 40;
pub const MAX_ITEMS_PER_TAG: usize = 5000;

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ItemTag {
    pub name: String,
    pub item_ids: Vec<i32>,
}

pub async fn migrate(client: &mut Client) -> Result<(), ApiError> {
    if crate::db::has_migration_run(client, "add_item_tags").await? {
        return Ok(());
    }

    let transaction = client.transaction().await?;
    transaction
        .batch_execute(
            r#"
CREATE TABLE IF NOT EXISTS groupironman.item_tags (
    group_id BIGINT NOT NULL REFERENCES groupironman.groups(group_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    item_ids INTEGER[] NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (group_id, name)
);
"#,
        )
        .await?;
    crate::db::commit_migration(&transaction, "add_item_tags").await?;
    transaction.commit().await?;
    Ok(())
}

/// Trims the name and collapses inner whitespace. Errors when it is empty or
/// too long.
pub fn normalize_name(name: &str) -> Result<String, ApiError> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > MAX_NAME_LENGTH {
        return Err(ApiError::GroupMemberValidationError(format!(
            "tag names must be 1 to {} characters",
            MAX_NAME_LENGTH
        )));
    }
    Ok(name)
}

/// Drops non-positive ids and duplicates, and sorts.
pub fn normalize_item_ids(item_ids: &[i32]) -> Result<Vec<i32>, ApiError> {
    let mut ids: Vec<i32> = item_ids.iter().copied().filter(|id| *id > 0).collect();
    ids.sort_unstable();
    ids.dedup();
    if ids.len() > MAX_ITEMS_PER_TAG {
        return Err(ApiError::GroupMemberValidationError(format!(
            "a tag can have at most {} items",
            MAX_ITEMS_PER_TAG
        )));
    }
    Ok(ids)
}

pub async fn get_item_tags(client: &Client, group_id: i64) -> Result<Vec<ItemTag>, ApiError> {
    let rows = client
        .query(
            "SELECT name, item_ids FROM groupironman.item_tags WHERE group_id = $1 ORDER BY lower(name)",
            &[&group_id],
        )
        .await?;
    Ok(rows
        .into_iter()
        .map(|row| ItemTag {
            name: row.get(0),
            item_ids: row.get(1),
        })
        .collect())
}

/// Creates the tag or replaces its items.
pub async fn set_item_tag(client: &Client, group_id: i64, tag: &ItemTag) -> Result<(), ApiError> {
    let existing: i64 = client
        .query_one(
            "SELECT COUNT(*) FROM groupironman.item_tags WHERE group_id = $1 AND name <> $2",
            &[&group_id, &tag.name],
        )
        .await?
        .get(0);
    if existing >= MAX_TAGS {
        return Err(ApiError::GroupMemberValidationError(format!(
            "a group can have at most {} tags",
            MAX_TAGS
        )));
    }
    client
        .execute(
            r#"
INSERT INTO groupironman.item_tags (group_id, name, item_ids, updated_at)
VALUES ($1, $2, $3, NOW())
ON CONFLICT (group_id, name) DO UPDATE SET item_ids = EXCLUDED.item_ids, updated_at = NOW()
"#,
            &[&group_id, &tag.name, &tag.item_ids],
        )
        .await?;
    Ok(())
}

pub async fn delete_item_tag(client: &Client, group_id: i64, name: &str) -> Result<(), ApiError> {
    client
        .execute(
            "DELETE FROM groupironman.item_tags WHERE group_id = $1 AND name = $2",
            &[&group_id, &name],
        )
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_names() {
        assert_eq!(
            normalize_name("  Keep   for Inferno ").unwrap(),
            "Keep for Inferno"
        );
        assert!(normalize_name("   ").is_err());
        assert!(normalize_name(&"x".repeat(MAX_NAME_LENGTH + 1)).is_err());
    }

    #[test]
    fn normalizes_item_ids() {
        assert_eq!(
            normalize_item_ids(&[4151, -1, 0, 995, 4151]).unwrap(),
            vec![995, 4151]
        );
        let too_many: Vec<i32> = (1..=(MAX_ITEMS_PER_TAG as i32 + 1)).collect();
        assert!(normalize_item_ids(&too_many).is_err());
    }
}
