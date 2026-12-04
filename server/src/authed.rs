use crate::auth_middleware::Authenticated;
use crate::category_edits::{self, CategoryEdit};
use crate::db;
use crate::error::ApiError;
use crate::item_history;
use crate::item_tags::{self, ItemTag};
use crate::location_history;
use crate::models::{
    AmIInGroupRequest, GroupItemsHistory, GroupMember, GroupSkillData, MemberItemHistory,
    MemberLocationHistory, RenameGroupMember, SHARED_MEMBER,
};
use crate::validators::{valid_name, validate_member_prop_length, ArrayFormat};
use actix_web::{delete, get, post, put, web, Error, HttpResponse};
use chrono::{DateTime, Utc};
use deadpool_postgres::{Client, Pool};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tokio::sync::mpsc;

#[post("/add-group-member")]
pub async fn add_group_member(
    auth: Authenticated,
    group_member: web::Json<GroupMember>,
    db_pool: web::Data<Pool>,
) -> Result<HttpResponse, Error> {
    if group_member.name.eq(SHARED_MEMBER) {
        return Ok(
            HttpResponse::BadRequest().body(format!("Member name {} not allowed", SHARED_MEMBER))
        );
    }

    if !valid_name(&group_member.name) {
        return Ok(HttpResponse::BadRequest()
            .body(format!("Member name {} is not valid", group_member.name)));
    }

    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    db::add_group_member(&client, auth.group_id, &group_member.name).await?;
    Ok(HttpResponse::Created().finish())
}

#[delete("/delete-group-member")]
pub async fn delete_group_member(
    auth: Authenticated,
    group_member: web::Json<GroupMember>,
    db_pool: web::Data<Pool>,
) -> Result<HttpResponse, Error> {
    if group_member.name.eq(SHARED_MEMBER) {
        return Ok(
            HttpResponse::BadRequest().body(format!("Member name {} not allowed", SHARED_MEMBER))
        );
    }

    let mut client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    db::delete_group_member(&mut client, auth.group_id, &group_member.name).await?;
    Ok(HttpResponse::Ok().finish())
}

#[put("/rename-group-member")]
pub async fn rename_group_member(
    auth: Authenticated,
    rename_member: web::Json<RenameGroupMember>,
    db_pool: web::Data<Pool>,
) -> Result<HttpResponse, Error> {
    if rename_member.original_name.eq(SHARED_MEMBER) || rename_member.new_name.eq(SHARED_MEMBER) {
        return Ok(
            HttpResponse::BadRequest().body(format!("Member name {} not allowed", SHARED_MEMBER))
        );
    }

    if !valid_name(&rename_member.new_name) {
        return Ok(HttpResponse::BadRequest().body(format!(
            "Member name {} is not valid",
            rename_member.new_name
        )));
    }

    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    db::rename_group_member(
        &client,
        auth.group_id,
        &rename_member.original_name,
        &rename_member.new_name,
    )
    .await?;
    Ok(HttpResponse::Ok().finish())
}

#[post("/update-group-member")]
pub async fn update_group_member(
    auth: Authenticated,
    group_member: web::Json<GroupMember>,
    sender: web::Data<mpsc::Sender<GroupMember>>,
) -> Result<HttpResponse, Error> {
    if group_member.name.eq(SHARED_MEMBER) {
        return Ok(
            HttpResponse::BadRequest().body(format!("Member name {} not allowed", SHARED_MEMBER))
        );
    }

    let mut group_member_inner: GroupMember = group_member.into_inner();
    group_member_inner.group_id = Some(auth.group_id);

    validate_member_prop_length("stats", &group_member_inner.stats, 7, 7, ArrayFormat::Flat)?;
    validate_member_prop_length(
        "coordinates",
        &group_member_inner.coordinates,
        3,
        4,
        ArrayFormat::Flat,
    )?;
    validate_member_prop_length(
        "skills",
        &group_member_inner.skills,
        23,
        24,
        ArrayFormat::Flat,
    )?;
    validate_member_prop_length(
        "quests",
        &group_member_inner.quests,
        0,
        250,
        ArrayFormat::Flat,
    )?;
    validate_member_prop_length(
        "inventory",
        &group_member_inner.inventory,
        56,
        56,
        ArrayFormat::ItemPairs,
    )?;
    validate_member_prop_length(
        "equipment",
        &group_member_inner.equipment,
        28,
        28,
        ArrayFormat::ItemPairs,
    )?;
    validate_member_prop_length(
        "bank",
        &group_member_inner.bank,
        0,
        3000,
        ArrayFormat::ItemPairs,
    )?;
    validate_member_prop_length(
        "shared_bank",
        &group_member_inner.shared_bank,
        0,
        1000,
        ArrayFormat::ItemPairs,
    )?;
    validate_member_prop_length(
        "rune_pouch",
        &group_member_inner.rune_pouch,
        6,
        8,
        ArrayFormat::ItemPairs,
    )?;
    validate_member_prop_length(
        "seed_vault",
        &group_member_inner.seed_vault,
        0,
        500,
        ArrayFormat::ItemPairs,
    )?;
    validate_member_prop_length(
        "deposited",
        &group_member_inner.deposited,
        0,
        200,
        ArrayFormat::ItemPairs,
    )?;
    validate_member_prop_length(
        "diary_vars",
        &group_member_inner.diary_vars,
        0,
        62,
        ArrayFormat::Flat,
    )?;
    validate_member_prop_length(
        "collection_log_v2",
        &group_member_inner.collection_log_v2,
        0,
        4000,
        ArrayFormat::Flat,
    )?;
    validate_member_prop_length(
        "potion_storage",
        &group_member_inner.potion_storage,
        0,
        400,
        ArrayFormat::ItemPairs,
    )?;

    match sender.send(group_member_inner).await {
        Ok(_) => Ok(HttpResponse::Ok().finish()),
        Err(_) => Ok(HttpResponse::InternalServerError().body("Failed to submit player update")),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GetGroupDataQuery {
    pub from_time: DateTime<Utc>,
}
#[get("/get-group-data")]
pub async fn get_group_data(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    query: web::Query<GetGroupDataQuery>,
) -> Result<web::Json<Vec<GroupMember>>, Error> {
    let from_time = query.from_time;
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let group_members = db::get_group_data(&client, auth.group_id, &from_time).await?;
    Ok(web::Json(group_members))
}

#[derive(Deserialize)]
pub enum SkillDataPeriod {
    Day,
    Week,
    Month,
    Year,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GetSkillDataQuery {
    pub period: SkillDataPeriod,
}
#[get("/get-skill-data")]
pub async fn get_skill_data(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    query: web::Query<GetSkillDataQuery>,
) -> Result<web::Json<GroupSkillData>, Error> {
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let aggregate_period = match query.period {
        SkillDataPeriod::Day => db::AggregatePeriod::Day,
        SkillDataPeriod::Week => db::AggregatePeriod::Month,
        SkillDataPeriod::Month => db::AggregatePeriod::Month,
        SkillDataPeriod::Year => db::AggregatePeriod::Year,
    };
    let group_skill_data =
        db::get_skills_for_period(&client, auth.group_id, aggregate_period).await?;
    Ok(web::Json(group_skill_data))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GetItemHistoryQuery {
    pub item_id: i32,
}
#[get("/get-item-history")]
pub async fn get_item_history(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    query: web::Query<GetItemHistoryQuery>,
) -> Result<web::Json<Vec<MemberItemHistory>>, Error> {
    if query.item_id <= 0 {
        return Err(
            ApiError::GroupMemberValidationError("item_id must be positive".to_string()).into(),
        );
    }
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let history = item_history::get_item_history(&client, auth.group_id, query.item_id).await?;
    Ok(web::Json(history))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GetLocationHistoryQuery {
    pub member: Option<String>,
    pub from: Option<DateTime<Utc>>,
    pub to: Option<DateTime<Utc>>,
}
/// Defaults to the last 24 hours for every member.
#[get("/get-location-history")]
pub async fn get_location_history(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    query: web::Query<GetLocationHistoryQuery>,
) -> Result<web::Json<Vec<MemberLocationHistory>>, Error> {
    let to = query.to.unwrap_or_else(Utc::now);
    let from = query.from.unwrap_or(to - chrono::Duration::hours(24));
    if from >= to {
        return Err(
            ApiError::GroupMemberValidationError("from must be before to".to_string()).into(),
        );
    }
    if to - from > chrono::Duration::days(location_history::MAX_QUERY_RANGE_DAYS) {
        return Err(ApiError::GroupMemberValidationError(format!(
            "time range can be at most {} days",
            location_history::MAX_QUERY_RANGE_DAYS
        ))
        .into());
    }
    let member = query.member.as_deref().filter(|m| !m.is_empty());
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let history =
        location_history::get_location_history(&client, auth.group_id, member, from, to).await?;
    Ok(web::Json(history))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GetItemsHistoryQuery {
    pub period: SkillDataPeriod,
}
/// All item totals for the group over a period, for the wealth graphs.
#[get("/get-items-history")]
pub async fn get_items_history(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    query: web::Query<GetItemsHistoryQuery>,
) -> Result<web::Json<GroupItemsHistory>, Error> {
    let days = match query.period {
        SkillDataPeriod::Day => 1,
        SkillDataPeriod::Week => 7,
        SkillDataPeriod::Month => 30,
        SkillDataPeriod::Year => 365,
    };
    let since = Utc::now() - chrono::Duration::days(days);
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let history = item_history::get_group_items_history(&client, auth.group_id, since).await?;
    Ok(web::Json(history))
}

#[derive(Serialize)]
pub struct ItemTags {
    pub tags: Vec<ItemTag>,
}

#[get("/item-tags")]
pub async fn get_item_tags(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
) -> Result<web::Json<ItemTags>, Error> {
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let tags = item_tags::get_item_tags(&client, auth.group_id).await?;
    Ok(web::Json(ItemTags { tags }))
}

/// Creates a tag, or replaces the items of an existing one.
#[put("/item-tags")]
pub async fn set_item_tag(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    body: web::Json<ItemTag>,
) -> Result<web::Json<ItemTag>, Error> {
    let tag = ItemTag {
        name: item_tags::normalize_name(&body.name)?,
        item_ids: item_tags::normalize_item_ids(&body.item_ids)?,
    };
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    item_tags::set_item_tag(&client, auth.group_id, &tag).await?;
    Ok(web::Json(tag))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeleteItemTag {
    pub name: String,
}

#[delete("/item-tags")]
pub async fn delete_item_tag(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    body: web::Json<DeleteItemTag>,
) -> Result<HttpResponse, Error> {
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    item_tags::delete_item_tag(&client, auth.group_id, &body.name).await?;
    Ok(HttpResponse::Ok().finish())
}

#[derive(Serialize)]
pub struct CategoryEdits {
    pub edits: Vec<CategoryEdit>,
}

#[get("/category-edits")]
pub async fn get_category_edits(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
) -> Result<web::Json<CategoryEdits>, Error> {
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let edits = category_edits::get_category_edits(&client, auth.group_id).await?;
    Ok(web::Json(CategoryEdits { edits }))
}

/// Saves the group's changes to one built-in category.
#[put("/category-edits")]
pub async fn set_category_edit(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    body: web::Json<CategoryEdit>,
) -> Result<web::Json<CategoryEdit>, Error> {
    let edit = category_edits::normalize(&body)?;
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    category_edits::set_category_edit(&client, auth.group_id, &edit).await?;
    Ok(web::Json(edit))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeleteCategoryEdit {
    pub key: String,
}

/// Puts a category back to its default items and name.
#[delete("/category-edits")]
pub async fn delete_category_edit(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    body: web::Json<DeleteCategoryEdit>,
) -> Result<HttpResponse, Error> {
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    category_edits::delete_category_edit(&client, auth.group_id, &body.key).await?;
    Ok(HttpResponse::Ok().finish())
}

#[get("/am-i-logged-in")]
pub async fn am_i_logged_in(_auth: Authenticated) -> Result<HttpResponse, Error> {
    Ok(HttpResponse::Ok().finish())
}

#[get("/am-i-in-group")]
pub async fn am_i_in_group(
    auth: Authenticated,
    db_pool: web::Data<Pool>,
    q: web::Query<AmIInGroupRequest>,
) -> Result<HttpResponse, Error> {
    let client: Client = db_pool.get().await.map_err(ApiError::PoolError)?;
    let in_group: bool = db::is_member_in_group(&client, auth.group_id, &q.member_name).await?;

    if !in_group {
        return Ok(HttpResponse::Unauthorized().body("Player is not a member of this group"));
    }
    Ok(HttpResponse::Ok().finish())
}

#[get("/collection-log")]
pub async fn get_collection_log() -> Result<web::Json<HashMap<String, Vec<i32>>>, Error> {
    Ok(web::Json(HashMap::new()))
}
