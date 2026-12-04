//! The group's alchables blacklist: name fragments the Items page leaves out
//! of its Alchables filter. One list per group, edited from the Items page.
//! A group that never saved a list gets `None`, and the site uses its
//! built-in defaults.

use crate::error::ApiError;
use deadpool_postgres::Client;

pub const MAX_ENTRIES: usize = 500;
pub const MAX_ENTRY_LENGTH: usize = 100;

pub async fn migrate(client: &mut Client) -> Result<(), ApiError> {
    if crate::db::has_migration_run(client, "add_alch_blacklist").await? {
        return Ok(());
    }

    let transaction = client.transaction().await?;
    transaction
        .batch_execute(
            r#"
CREATE TABLE IF NOT EXISTS groupironman.alch_blacklist (
    group_id BIGINT PRIMARY KEY REFERENCES groupironman.groups(group_id) ON DELETE CASCADE,
    entries TEXT[] NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
"#,
        )
        .await?;
    crate::db::commit_migration(&transaction, "add_alch_blacklist").await?;
    transaction.commit().await?;
    Ok(())
}

/// Trims, lower-cases, drops empties and duplicates, and sorts. Errors when
/// the list or an entry is too long.
pub fn normalize_entries(entries: &[String]) -> Result<Vec<String>, ApiError> {
    if entries.len() > MAX_ENTRIES {
        return Err(ApiError::GroupMemberValidationError(format!(
            "blacklist can have at most {} entries",
            MAX_ENTRIES
        )));
    }
    let mut result: Vec<String> = Vec::with_capacity(entries.len());
    for entry in entries {
        let entry = entry.trim().to_lowercase();
        if entry.is_empty() {
            continue;
        }
        if entry.chars().count() > MAX_ENTRY_LENGTH {
            return Err(ApiError::GroupMemberValidationError(format!(
                "blacklist entries can be at most {} characters",
                MAX_ENTRY_LENGTH
            )));
        }
        result.push(entry);
    }
    result.sort();
    result.dedup();
    Ok(result)
}

pub async fn get_alch_blacklist(
    client: &Client,
    group_id: i64,
) -> Result<Option<Vec<String>>, ApiError> {
    let row = client
        .query_opt(
            "SELECT entries FROM groupironman.alch_blacklist WHERE group_id = $1",
            &[&group_id],
        )
        .await?;
    Ok(row.map(|row| row.get(0)))
}

pub async fn set_alch_blacklist(
    client: &Client,
    group_id: i64,
    entries: &[String],
) -> Result<(), ApiError> {
    client
        .execute(
            r#"
INSERT INTO groupironman.alch_blacklist (group_id, entries, updated_at)
VALUES ($1, $2, NOW())
ON CONFLICT (group_id) DO UPDATE SET entries = EXCLUDED.entries, updated_at = NOW()
"#,
            &[&group_id, &entries],
        )
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_entries() {
        let entries = vec![
            "  Cannonball ".to_string(),
            "repair kit".to_string(),
            "".to_string(),
            "cannonball".to_string(),
        ];
        assert_eq!(
            normalize_entries(&entries).unwrap(),
            vec!["cannonball".to_string(), "repair kit".to_string()]
        );
    }

    #[test]
    fn rejects_long_lists_and_entries() {
        assert!(normalize_entries(&vec!["a".to_string(); MAX_ENTRIES + 1]).is_err());
        assert!(normalize_entries(&["x".repeat(MAX_ENTRY_LENGTH + 1)]).is_err());
    }
}
