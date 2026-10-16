//! One file column of an import, as chosen: stored with the line so Run
//! again repeats exactly the same choices, and read back as a column plan
//! (nothing is re-defaulted).

pub use super::_entities::import_columns::{ActiveModel, Entity, Model};
use sea_orm::{entity::prelude::*, ActiveValue::Set};
use serde_json::json;

use super::spreadsheet_import::{
    plan::{Chosen, ColumnPlan},
    suggest::Suggestion,
};
use crate::spreadsheet::{
    cell_values::{defaults, ColumnSpec, ColumnType, Decimals, ReadingChoices},
    formats::{Currency, DateOrder, TimePrecision},
};

pub type ImportColumns = Entity;

#[async_trait::async_trait]
impl ActiveModelBehavior for ActiveModel {
    async fn before_save<C>(self, _db: &C, insert: bool) -> std::result::Result<Self, DbErr>
    where
        C: ConnectionTrait,
    {
        if !insert && self.updated_at.is_unchanged() {
            let mut this = self;
            this.updated_at = sea_orm::ActiveValue::Set(chrono::Utc::now().into());
            Ok(this)
        } else {
            Ok(self)
        }
    }
}

fn text_of<T: serde::Serialize>(v: &T) -> Option<String> {
    serde_json::to_value(v)
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string))
}

fn read_enum<T: serde::de::DeserializeOwned>(s: Option<&str>) -> Option<T> {
    s.and_then(|s| serde_json::from_value(json!(s)).ok())
}

impl Model {
    /// Stores what was chosen for one file column, so Run again repeats it.
    ///
    /// # Errors
    /// On a database error.
    pub async fn store<C: ConnectionTrait>(
        db: &C,
        import_id: i64,
        c: &ColumnPlan,
    ) -> Result<(), DbErr> {
        ActiveModel {
            import_id: Set(import_id),
            position: Set(i64::from(c.position)),
            header: Set(c.header.clone()),
            // "added": becomes a new column; "mapped": goes into an existing one.
            action: Set(if c.skipped {
                "skipped"
            } else if c.added {
                "added"
            } else {
                "mapped"
            }
            .into()),
            column_id: Set(c.column_id),
            name: Set(Some(c.name.clone())),
            col_type: Set(Some(c.spec.kind.label().to_string())),
            required: Set(c.required),
            is_unique: Set(c.unique),
            is_key: Set(c.key),
            is_display: Set(c.display),
            link_to_table_id: Set(c.spec.link_to.filter(|_| c.spec.kind == ColumnType::Link)),
            decimal_places: Set(match c.spec.decimals {
                Decimals::General => None,
                Decimals::Places(p) => Some(i64::from(p)),
            }),
            currency: Set(c.spec.currency.map(|c| c.symbol().to_string())),
            date_order: Set(Some(c.reading.text_date_order.label().to_string())),
            time_zone: Set(Some(c.reading.time_zone.name().to_string())),
            time_shown_to: Set(text_of(&c.spec.time_shown_to)),
            phone_country: Set(Some(c.reading.country.clone())),
            percent_reading: Set(Some(
                if c.reading.percent_fractions {
                    "fractions"
                } else {
                    "percentages"
                }
                .into(),
            )),
            kept_as_written: Set(json!({
                "spaces": c.reading.keep_spaces,
                "as_written": c.reading.keep_as_written,
            })),
            options: Set(Some(json!({
                "date_display": c.spec.date_display.label(),
                "options": c.spec.options,
            }))),
            ..Default::default()
        }
        .insert(db)
        .await?;
        Ok(())
    }

    /// The stored choices, back as column plans (nothing re-defaulted).
    #[must_use]
    pub fn plans(rows: &[Self]) -> Vec<ColumnPlan> {
        rows.iter()
            .map(|r| {
                let kind = r
                    .col_type
                    .as_deref()
                    .and_then(ColumnType::from_label)
                    .unwrap_or(ColumnType::Text);
                let date_display = r
                    .options
                    .as_ref()
                    .and_then(|o| o.get("date_display"))
                    .and_then(|v| v.as_str())
                    .and_then(|s| read_enum(Some(s)))
                    .unwrap_or(DateOrder::DayMonth);
                let spec = ColumnSpec {
                    kind,
                    decimals: r
                        .decimal_places
                        .and_then(|d| u32::try_from(d).ok())
                        .map_or(Decimals::General, Decimals::Places),
                    currency: r.currency.as_deref().and_then(Currency::from_marker),
                    date_display,
                    time_shown_to: read_enum(r.time_shown_to.as_deref())
                        .unwrap_or(TimePrecision::Minutes),
                    link_to: r.link_to_table_id,
                    options: r
                        .options
                        .as_ref()
                        .and_then(|o| o.get("options"))
                        .and_then(|v| serde_json::from_value(v.clone()).ok())
                        .unwrap_or_default(),
                };
                let country = r.phone_country.clone().unwrap_or_else(|| "IN".into());
                ColumnPlan {
                    position: u32::try_from(r.position).unwrap_or(u32::MAX),
                    header: r.header.clone(),
                    name: r.name.clone().unwrap_or_else(|| r.header.clone()),
                    name_note: None,
                    skipped: r.action == "skipped",
                    reading: ReadingChoices {
                        time_zone: r
                            .time_zone
                            .as_deref()
                            .and_then(|z| z.parse().ok())
                            .unwrap_or(chrono_tz::Tz::UTC),
                        text_date_order: read_enum(r.date_order.as_deref())
                            .unwrap_or(DateOrder::DayMonth),
                        keep_spaces: r
                            .kept_as_written
                            .get("spaces")
                            .and_then(serde_json::Value::as_bool)
                            .unwrap_or(false),
                        country: country.clone(),
                        percent_fractions: r.percent_reading.as_deref() == Some("fractions"),
                        keep_as_written: r
                            .kept_as_written
                            .get("as_written")
                            .and_then(serde_json::Value::as_bool)
                            .unwrap_or(false),
                    },
                    required: r.required,
                    unique: r.is_unique,
                    key: r.is_key,
                    display: r.is_display,
                    suggestion: Suggestion {
                        kind,
                        reason: String::new(),
                    },
                    defaults: defaults::infer(std::iter::empty(), kind, &country),
                    chosen: Chosen::default(),
                    merged_spellings: Vec::new(),
                    column_id: r.column_id,
                    added: r.action == "added",
                    spec,
                }
            })
            .collect()
    }
}
