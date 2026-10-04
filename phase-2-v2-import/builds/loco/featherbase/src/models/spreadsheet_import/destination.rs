//! Choosing where the rows go: an existing table when at least half of the
//! file's columns match its column names (ignoring letter case and spaces),
//! ranked by how many match, then how close its name is to the file's
//! (Levenshtein), then tables in the module I started from, then by name;
//! otherwise a new table named from the file.

use std::collections::HashMap;

use sea_orm::{ColumnTrait, ConnectionTrait, DbErr, EntityTrait, QueryFilter};

use crate::{
    dtos::imports::TableRefView,
    models::{
        _entities::{columns, modules, tables},
        access::{Access, Right},
    },
};

/// Names compared ignoring letter case and all spaces.
#[must_use]
pub fn name_key(name: &str) -> String {
    crate::spreadsheet::cell_values::keys::normalise_key(name)
}

/// One existing table that matches the file well enough.
#[derive(Clone, Debug)]
pub struct Candidate {
    pub table: tables::Model,
    pub module: String,
    pub matching: usize,
    pub of: usize,
}

impl Candidate {
    #[must_use]
    pub fn view(&self) -> TableRefView {
        TableRefView {
            id: self.table.id,
            name: self.table.name.clone(),
            module: self.module.clone(),
            matching: format!("{} of {} columns match", self.matching, self.of),
        }
    }
}

/// Tables I can add records to or edit, ranked for this file.
///
/// # Errors
/// On a database error.
pub async fn candidates<C: ConnectionTrait>(
    db: &C,
    access: &Access,
    headers: &[String],
    file_name: &str,
    started_from: i64,
) -> Result<Vec<Candidate>, DbErr> {
    let live = tables::Entity::find()
        .filter(tables::Column::DeletedAt.is_null())
        .all(db)
        .await?;
    let usable: Vec<tables::Model> = live
        .into_iter()
        .filter(|t| access.can(t.id, Right::Add) || access.can(t.id, Right::Edit))
        .collect();
    if usable.is_empty() || headers.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<i64> = usable.iter().map(|t| t.id).collect();
    let mut names: HashMap<i64, Vec<String>> = HashMap::new();
    for c in columns::Entity::find()
        .filter(columns::Column::TableId.is_in(ids))
        .all(db)
        .await?
    {
        names.entry(c.table_id).or_default().push(name_key(&c.name));
    }
    let module_names: HashMap<i64, String> = modules::Entity::find()
        .all(db)
        .await?
        .into_iter()
        .map(|m| (m.id, m.name))
        .collect();
    let file_headers: Vec<String> = headers.iter().map(|h| name_key(h)).collect();
    let stem = super::review::name_from_file(file_name).to_lowercase();
    let mut found: Vec<(Candidate, usize)> = usable
        .into_iter()
        .filter_map(|t| {
            let theirs = names.get(&t.id)?;
            let matching = file_headers.iter().filter(|h| theirs.contains(h)).count();
            (matching * 2 >= file_headers.len() && matching > 0).then(|| {
                let distance = strsim::levenshtein(&t.name.to_lowercase(), &stem);
                (
                    Candidate {
                        module: module_names.get(&t.module_id).cloned().unwrap_or_default(),
                        table: t,
                        matching,
                        of: file_headers.len(),
                    },
                    distance,
                )
            })
        })
        .collect();
    found.sort_by(|(a, da), (b, db_)| {
        b.matching
            .cmp(&a.matching)
            .then(da.cmp(db_))
            .then((b.table.module_id == started_from).cmp(&(a.table.module_id == started_from)))
            .then(
                a.table
                    .name
                    .to_lowercase()
                    .cmp(&b.table.name.to_lowercase()),
            )
            .then(a.table.id.cmp(&b.table.id))
    });
    Ok(found.into_iter().map(|(c, _)| c).collect())
}

/// A table I chose by searching, if I can add to or edit it, with how many
/// of the file's columns match.
///
/// # Errors
/// On a database error.
pub async fn chosen<C: ConnectionTrait>(
    db: &C,
    access: &Access,
    table_id: i64,
    headers: &[String],
) -> Result<Option<Candidate>, DbErr> {
    let Some(table) = tables::Entity::find_by_id(table_id).one(db).await? else {
        return Ok(None);
    };
    if table.deleted_at.is_some() || !(access.can(table.id, Right::Add) || access.can(table.id, Right::Edit)) {
        return Ok(None);
    }
    let theirs: Vec<String> = columns::Entity::find()
        .filter(columns::Column::TableId.eq(table.id))
        .all(db)
        .await?
        .iter()
        .map(|c| name_key(&c.name))
        .collect();
    let matching = headers.iter().filter(|h| theirs.contains(&name_key(h))).count();
    let module = modules::Entity::find_by_id(table.module_id)
        .one(db)
        .await?
        .map(|m| m.name)
        .unwrap_or_default();
    Ok(Some(Candidate {
        table,
        module,
        matching,
        of: headers.len(),
    }))
}
