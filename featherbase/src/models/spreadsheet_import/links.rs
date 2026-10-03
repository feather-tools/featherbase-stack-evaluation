//! Links: the records of a linked table that the file's values name, loaded
//! once per import for only those values (review item 15), from the column's
//! own target table. A value matches the key column first, then the display
//! column, ignoring letter case; never the record's id.

use std::collections::HashMap;

use sea_orm::{ConnectionTrait, DatabaseBackend, DbErr, Statement};

use crate::{
    models::table_design::TableDef,
    spreadsheet::cell_values::{LinkLookup, LinkMatch},
};

/// The records of one linked table, by key and by display value.
#[derive(Clone, Debug, Default)]
pub struct LinkIndex {
    table: String,
    by_key: HashMap<String, Vec<i64>>,
    by_display: HashMap<String, Vec<i64>>,
    labels: HashMap<i64, String>,
}

impl LinkIndex {
    /// Loads the records whose key or display value is among `values`.
    ///
    /// # Errors
    /// On a database error.
    pub async fn load<'a, C: ConnectionTrait>(
        db: &C,
        target: &TableDef,
        values: impl IntoIterator<Item = &'a str>,
    ) -> Result<Self, DbErr> {
        let mut index = Self {
            table: target.table.name.clone(),
            ..Default::default()
        };
        let wanted: Vec<String> = values
            .into_iter()
            .map(|v| v.trim().to_lowercase())
            .filter(|v| !v.is_empty())
            .collect();
        let key = target.columns.iter().find(|c| c.key).map(|c| c.id);
        let display = target.display_column().map(|c| c.id);
        if wanted.is_empty() || (key.is_none() && display.is_none()) {
            return Ok(index);
        }
        // Identifiers come only from ids; the values are bound.
        let text =
            |id: Option<i64>| id.map_or_else(|| "NULL".to_string(), |id| format!("c_{id}::text"));
        let sql = format!(
            "SELECT id, {k}, {d} FROM data.t_{t} WHERE lower({k}) = ANY($1) OR lower({d}) = ANY($1)",
            k = text(key),
            d = text(display),
            t = target.table.id
        );
        let rows = db
            .query_all_raw(Statement::from_sql_and_values(
                DatabaseBackend::Postgres,
                sql,
                [wanted.into()],
            ))
            .await?;
        for row in rows {
            let id: i64 = row.try_get_by_index(0)?;
            let k: Option<String> = row.try_get_by_index(1)?;
            let d: Option<String> = row.try_get_by_index(2)?;
            if let Some(k) = &k {
                index.by_key.entry(k.to_lowercase()).or_default().push(id);
            }
            if let Some(d) = &d {
                index
                    .by_display
                    .entry(d.to_lowercase())
                    .or_default()
                    .push(id);
            }
            index.labels.insert(id, d.or(k).unwrap_or_default());
        }
        Ok(index)
    }
}

impl LinkLookup for LinkIndex {
    fn find(&self, text: &str) -> LinkMatch {
        let t = text.trim().to_lowercase();
        for map in [&self.by_key, &self.by_display] {
            match map.get(&t).map(Vec::as_slice) {
                Some([id]) => return LinkMatch::One(*id),
                Some([_, _, ..]) => return LinkMatch::Several,
                _ => {}
            }
        }
        LinkMatch::None
    }

    fn table_name(&self) -> &str {
        &self.table
    }

    fn label(&self, id: i64) -> Option<String> {
        self.labels.get(&id).cloned()
    }
}

/// The link index of every Link column, by file position, built from each
/// column's own target table and only the values the file names. A target
/// the person can't view is left out (its column then matches nothing).
///
/// # Errors
/// On a database error.
pub async fn for_columns<C: ConnectionTrait>(
    db: &C,
    access: &crate::models::access::Access,
    sheet: &crate::spreadsheet::Sheet,
    header_row: Option<u32>,
    columns: &[super::plan::ColumnPlan],
) -> Result<HashMap<u32, LinkIndex>, DbErr> {
    use crate::{models::access::Right, spreadsheet::cell_values::ColumnType};
    let data = super::plan::data_rows(sheet, header_row);
    let mut out = HashMap::new();
    for column in columns
        .iter()
        .filter(|c| !c.skipped && c.spec.kind == ColumnType::Link)
    {
        let Some(target_id) = column.spec.link_to else {
            continue;
        };
        if !access.can(target_id, Right::View) {
            continue;
        }
        let Ok(target) = TableDef::load(db, target_id).await else {
            continue;
        };
        let values: Vec<String> = data
            .iter()
            .filter_map(|r| r.cell(column.position).map(crate::spreadsheet::Cell::shown))
            .collect();
        let index = LinkIndex::load(db, &target, values.iter().map(String::as_str)).await?;
        out.insert(column.position, index);
    }
    Ok(out)
}
