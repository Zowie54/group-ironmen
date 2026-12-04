//! The group's changes to the built-in item categories: items added to or
//! taken out of a category, and a new display name. The categories
//! themselves ship with the site; only the differences are stored here, one
//! row per group and category key ("herblore/herbs").

use crate::error::ApiError;
use crate::item_tags::{normalize_item_ids, MAX_NAME_LENGTH};
use deadpool_postgres::Client;
use serde::{Deserialize, Serialize};

pub const MAX_EDITS: i64 = 200;
pub const MAX_KEY_LENGTH: usize = 64;

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct CategoryEdit {
    pub key: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub added: Vec<i32>,
    #[serde(default)]
    pub removed: Vec<i32>,
}

pub async fn migrate(client: &mut Client) -> Result<(), ApiError> {
    if crate::db::has_migration_run(client, "add_category_edits").await? {
        return Ok(());
    }

    let transaction = client.transaction().await?;
    transaction
        .batch_execute(
            r#"
CREATE TABLE IF NOT EXISTS groupironman.category_edits (
    group_id BIGINT NOT NULL REFERENCES groupironman.groups(group_id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    label TEXT,
    added INTEGER[] NOT NULL,
    removed INTEGER[] NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (group_id, key)
);
"#,
        )
        .await?;
    crate::db::commit_migration(&transaction, "add_category_edits").await?;
    transaction.commit().await?;
    Ok(())
}

fn invalid(message: String) -> ApiError {
    ApiError::GroupMemberValidationError(message)
}

/// A key is "category" or "category/subcategory": lowercase letters, digits
/// and dashes.
pub fn validate_key(key: &str) -> Result<String, ApiError> {
    let parts: Vec<&str> = key.split('/').collect();
    let part_ok = |part: &str| {
        !part.is_empty()
            && part
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    };
    if key.len() > MAX_KEY_LENGTH || parts.len() > 2 || !parts.iter().all(|p| part_ok(p)) {
        return Err(invalid(format!("invalid category key {:?}", key)));
    }
    Ok(key.to_string())
}

/// Trims the name; an empty name means "use the default".
pub fn normalize_label(label: &Option<String>) -> Result<Option<String>, ApiError> {
    let label = match label {
        Some(label) => label.split_whitespace().collect::<Vec<_>>().join(" "),
        None => return Ok(None),
    };
    if label.is_empty() {
        return Ok(None);
    }
    if label.chars().count() > MAX_NAME_LENGTH {
        return Err(invalid(format!(
            "category names must be at most {} characters",
            MAX_NAME_LENGTH
        )));
    }
    Ok(Some(label))
}

pub fn normalize(edit: &CategoryEdit) -> Result<CategoryEdit, ApiError> {
    let added = normalize_item_ids(&edit.added)?;
    let mut removed = normalize_item_ids(&edit.removed)?;
    // An item can't be both added and removed; adding wins.
    removed.retain(|id| added.binary_search(id).is_err());
    Ok(CategoryEdit {
        key: validate_key(&edit.key)?,
        label: normalize_label(&edit.label)?,
        added,
        removed,
    })
}

pub async fn get_category_edits(
    client: &Client,
    group_id: i64,
) -> Result<Vec<CategoryEdit>, ApiError> {
    let rows = client
        .query(
            "SELECT key, label, added, removed FROM groupironman.category_edits WHERE group_id = $1 ORDER BY key",
            &[&group_id],
        )
        .await?;
    Ok(rows
        .into_iter()
        .map(|row| CategoryEdit {
            key: row.get(0),
            label: row.get(1),
            added: row.get(2),
            removed: row.get(3),
        })
        .collect())
}

/// Saves the category's edits, replacing any earlier ones.
pub async fn set_category_edit(
    client: &Client,
    group_id: i64,
    edit: &CategoryEdit,
) -> Result<(), ApiError> {
    let existing: i64 = client
        .query_one(
            "SELECT COUNT(*) FROM groupironman.category_edits WHERE group_id = $1 AND key <> $2",
            &[&group_id, &edit.key],
        )
        .await?
        .get(0);
    if existing >= MAX_EDITS {
        return Err(invalid(format!(
            "a group can edit at most {} categories",
            MAX_EDITS
        )));
    }
    client
        .execute(
            r#"
INSERT INTO groupironman.category_edits (group_id, key, label, added, removed, updated_at)
VALUES ($1, $2, $3, $4, $5, NOW())
ON CONFLICT (group_id, key) DO UPDATE SET
    label = EXCLUDED.label, added = EXCLUDED.added, removed = EXCLUDED.removed, updated_at = NOW()
"#,
            &[
                &group_id,
                &edit.key,
                &edit.label,
                &edit.added,
                &edit.removed,
            ],
        )
        .await?;
    Ok(())
}

/// Puts the category back to how it ships.
pub async fn delete_category_edit(
    client: &Client,
    group_id: i64,
    key: &str,
) -> Result<(), ApiError> {
    client
        .execute(
            "DELETE FROM groupironman.category_edits WHERE group_id = $1 AND key = $2",
            &[&group_id, &key],
        )
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_keys() {
        assert!(validate_key("herblore").is_ok());
        assert!(validate_key("other/clue-uniques").is_ok());
        assert!(validate_key("").is_err());
        assert!(validate_key("Herblore").is_err());
        assert!(validate_key("a/b/c").is_err());
        assert!(validate_key("a/").is_err());
        assert!(validate_key("a b").is_err());
    }

    #[test]
    fn normalizes_edits() {
        let edit = normalize(&CategoryEdit {
            key: "herblore/herbs".to_string(),
            label: Some("  Herbs   & unfs ".to_string()),
            added: vec![249, 249, -1],
            removed: vec![249, 199],
        })
        .unwrap();
        assert_eq!(
            edit,
            CategoryEdit {
                key: "herblore/herbs".to_string(),
                label: Some("Herbs & unfs".to_string()),
                added: vec![249],
                removed: vec![199],
            }
        );
        let blank = CategoryEdit {
            key: "herblore".to_string(),
            label: Some("   ".to_string()),
            added: vec![],
            removed: vec![],
        };
        assert_eq!(normalize(&blank).unwrap().label, None);
        let long = CategoryEdit {
            label: Some("x".repeat(MAX_NAME_LENGTH + 1)),
            ..blank
        };
        assert!(normalize(&long).is_err());
    }
}
