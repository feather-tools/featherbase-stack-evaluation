//! The review: everything the app chose for me, my overrides on top, every
//! cell read, and the preview's counts. Stateless: the upload plus the
//! choices so far give the same review every time.

use std::{collections::HashMap, sync::Arc};

use chrono_tz::Tz;
use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder};

use super::{
    destination::Candidate,
    header,
    links::LinkIndex,
    plan::{
        self, count, decimals_phrase, resolve_new_columns, zone_label, Analysis, ColumnPlan,
        ColumnStats, Mode, NoExistingValues, UserSettings,
    },
    sheets,
};
use crate::{
    dtos::imports::{
        BrowserSettings, ColumnView, DestinationChoice, DestinationView, GridRow, HeaderChoice,
        ImportChoices, ModeView, NamedMode, NamedRef, Note, Review, RowValue, SheetView, TableColumnView, TableRefView,
        UploadView,
    },
    models::{
        _entities::{modules, uploads, users},
        access::{Access, Right},
        table_design,
    },
    spreadsheet::{
        cell_values::{self, ColumnType},
        formats::DateOrder,
        workbook::ROW_LIMIT,
        Sheet,
    },
};

/// The types offered on the review in this build.
pub const TYPES_OFFERED: &[ColumnType] = &[
    ColumnType::Text,
    ColumnType::LongText,
    ColumnType::WholeNumber,
    ColumnType::Number,
    ColumnType::Currency,
    ColumnType::Percent,
    ColumnType::YesNo,
    ColumnType::Date,
    ColumnType::DateTime,
    ColumnType::SingleChoice,
    ColumnType::MultipleChoice,
    ColumnType::Email,
    ColumnType::Url,
    ColumnType::Phone,
    ColumnType::Link,
];

/// The longest column name.
pub const NAME_LIMIT: usize = 100;

/// My settings: the profile's, else the browser's, else sensible defaults.
#[must_use]
pub fn user_settings(user: &users::Model, browser: &BrowserSettings) -> UserSettings {
    let zone = user
        .time_zone
        .as_deref()
        .or(browser.time_zone.as_deref())
        .and_then(|z| z.parse::<Tz>().ok())
        .unwrap_or(Tz::UTC);
    let order = user
        .date_order
        .as_deref()
        .or(browser.date_order.as_deref())
        .and_then(|o| serde_json::from_value::<DateOrder>(serde_json::json!(o)).ok())
        .unwrap_or(DateOrder::DayMonth);
    let country = user
        .country
        .clone()
        .or_else(|| browser.country.clone())
        .unwrap_or_else(|| "IN".into());
    UserSettings {
        time_zone: zone,
        date_order: order,
        country,
    }
}

/// A new table's name from the file's: no extension, dashes and underscores
/// as spaces, trailing years and numbers dropped, a capital first letter.
#[must_use]
pub fn name_from_file(file_name: &str) -> String {
    let stem = file_name
        .rsplit_once('.')
        .map_or(file_name, |(stem, _)| stem);
    let spaced = stem.replace(['-', '_'], " ");
    let mut words: Vec<&str> = spaced.split_whitespace().collect();
    while words.len() > 1
        && words
            .last()
            .is_some_and(|w| w.chars().all(|c| c.is_ascii_digit()))
    {
        words.pop();
    }
    let joined = words.join(" ");
    let mut chars = joined.chars();
    chars.next().map_or_else(String::new, |first| {
        first.to_uppercase().collect::<String>() + chars.as_str()
    })
}

/// Everything resolved for one import: the input to the preview and the run.
pub struct Resolved {
    pub upload: uploads::Model,
    pub sheet_name: String,
    pub sheet: Arc<Sheet>,
    pub header_row: Option<u32>,
    pub module: modules::Model,
    pub table_name: String,
    pub columns: Vec<ColumnPlan>,
    pub me: UserSettings,
    /// Link indexes by file position.
    pub links: Arc<HashMap<u32, LinkIndex>>,
    pub destination: Destination,
    /// Existing tables matching at least half the file's columns, best first.
    pub candidates: Vec<Candidate>,
    /// The existing table the rows go into, as it is now.
    pub table: Option<table_design::TableDef>,
    /// Into an existing table: how rows go in.
    pub mode: ModeChoice,
}

/// How rows go into an existing table, chosen for me or by me.
#[derive(Clone, Debug)]
pub struct ModeChoice {
    pub mode: Mode,
    pub chosen_by_you: bool,
    pub offered: Vec<Mode>,
    /// The column rows match on.
    pub match_column: Option<i64>,
    /// The key, then the unique columns.
    pub match_columns: Vec<(i64, String)>,
}

impl ModeChoice {
    fn new_table() -> Self {
        Self {
            mode: Mode::Add,
            chosen_by_you: false,
            offered: vec![Mode::Add],
            match_column: None,
            match_columns: Vec::new(),
        }
    }
}

/// The modes I may use for a table (adding needs Add, updating needs Edit
/// and a column to match on), the one chosen ("Update matching rows" on the
/// key when the table has one and I may edit, else "Add every row"), and
/// the match column.
#[must_use]
pub fn resolve_mode(table: &table_design::TableDef, access: &Access, choices: &ImportChoices) -> ModeChoice {
    let mut match_columns: Vec<(i64, String)> = table
        .columns
        .iter()
        .filter(|c| c.key)
        .chain(table.columns.iter().filter(|c| c.unique && !c.key))
        .map(|c| (c.id, c.name.clone()))
        .collect();
    match_columns.dedup();
    let add = access.can(table.table.id, Right::Add);
    let edit = access.can(table.table.id, Right::Edit) && !match_columns.is_empty();
    let mut offered = Vec::new();
    if add {
        offered.push(Mode::Add);
    }
    if edit {
        offered.push(Mode::Update);
    }
    if add && edit {
        offered.push(Mode::UpdateOrAdd);
    }
    let has_key = table.columns.iter().any(|c| c.key);
    let default = if edit && (has_key || !add) { Mode::Update } else { Mode::Add };
    let picked = choices
        .mode
        .as_deref()
        .and_then(Mode::from_name)
        .filter(|m| offered.contains(m));
    let mode = picked.unwrap_or(default);
    let match_column = choices
        .match_column
        .filter(|id| match_columns.iter().any(|(c, _)| c == id))
        .or_else(|| table.columns.iter().find(|c| c.key).map(|c| c.id))
        .or_else(|| (match_columns.len() == 1).then(|| match_columns[0].0))
        .filter(|_| mode != Mode::Add);
    ModeChoice {
        mode,
        chosen_by_you: picked.is_some(),
        offered,
        match_column,
        match_columns,
    }
}

/// Where the rows go.
#[derive(Clone, Debug)]
pub enum Destination {
    New,
    Existing(Candidate),
}

/// Resolves my choices against the upload.
///
/// # Errors
/// 404 for an upload that isn't mine; 400 for a file problem.
pub async fn resolve(
    ctx: &AppContext,
    user: &users::Model,
    access: &Access,
    upload_pid: &str,
    choices: &ImportChoices,
    browser: &BrowserSettings,
) -> Result<(Resolved, Arc<sheets::WorkbookSummary>)> {
    let upload = uploads::Model::find_mine(&ctx.db, upload_pid, user.id).await?;
    let bytes = upload.bytes(ctx).await?;
    let summary =
        sheets::summarise(ctx, &upload.storage_key, &upload.file_name, bytes.clone()).await?;
    let sheet_name = choices
        .sheet
        .clone()
        .filter(|s| summary.sheets.iter().any(|i| &i.name == s))
        .or_else(|| summary.chosen.clone())
        .or_else(|| summary.sheets.first().map(|s| s.name.clone()))
        .ok_or_else(|| Error::BadRequest("This file has no sheets.".into()))?;
    let sheet = sheets::sheet(
        ctx,
        &upload.storage_key,
        &upload.file_name,
        bytes,
        &sheet_name,
    )
    .await?;
    let header_row = match &choices.header {
        Some(HeaderChoice::Row { row }) => Some(*row),
        Some(HeaderChoice::NoHeader) => None,
        None => header::find(&sheet),
    };
    let all_modules = modules::Entity::find()
        .order_by_asc(modules::Column::Name)
        .all(&ctx.db)
        .await?;
    let module = choices
        .module_id
        .and_then(|id| all_modules.iter().find(|m| m.id == id && access.can_create_tables(m.id)))
        .or_else(|| all_modules.iter().find(|m| access.can_create_tables(m.id)))
        // Someone who can create tables nowhere: the module they started
        // from, so the review names it.
        .or_else(|| choices.module_id.and_then(|id| all_modules.iter().find(|m| m.id == id)))
        .or_else(|| all_modules.first())
        .cloned()
        .ok_or_else(|| Error::BadRequest("There is no module to import into.".into()))?;
    let me = user_settings(user, browser);
    let table_name = choices
        .table_name
        .clone()
        .map(|n| n.trim().to_string())
        .unwrap_or_else(|| name_from_file(&upload.file_name));
    let headers = header::names(&sheet, header_row);
    let started_from = choices.module_id.unwrap_or(module.id);
    let candidates =
        super::destination::candidates(&ctx.db, access, &headers, &upload.file_name, started_from)
            .await?;
    let destination = match &choices.destination {
        Some(DestinationChoice::New) => Destination::New,
        Some(DestinationChoice::Existing { table_id }) => {
            match candidates.iter().find(|c| c.table.id == *table_id).cloned() {
                Some(c) => Destination::Existing(c),
                // A table found by searching: any I can add to or edit.
                None => super::destination::chosen(&ctx.db, access, *table_id, &headers)
                    .await?
                    .map_or(Destination::New, Destination::Existing),
            }
        }
        None => candidates
            .first()
            .cloned()
            .map_or(Destination::New, Destination::Existing),
    };
    let table = match &destination {
        Destination::New => None,
        Destination::Existing(c) => Some(
            table_design::TableDef::load(&ctx.db, c.table.id)
                .await
                .map_err(|_| Error::NotFound)?,
        ),
    };
    let columns = match &table {
        None => resolve_new_columns(
            &sheet,
            header_row,
            &choices.columns,
            choices.display_column,
            &me,
        ),
        Some(t) => plan::resolve_existing_columns(
            &sheet,
            header_row,
            &choices.columns,
            t,
            access.can(t.table.id, Right::ChangeColumns),
            &me,
        ),
    };
    let links =
        Arc::new(super::links::for_columns(&ctx.db, access, &sheet, header_row, &columns).await?);
    Ok((
        Resolved {
            upload,
            sheet_name,
            sheet,
            header_row,
            module,
            table_name,
            links,
            destination,
            candidates,
            columns,
            me,
            mode: table
                .as_ref()
                .map_or_else(ModeChoice::new_table, |t| resolve_mode(t, access, choices)),
            table,
        },
        summary,
    ))
}

fn column_view(plan: &ColumnPlan, stats: &ColumnStats) -> ColumnView {
    let dont = u32::try_from(stats.dont_fit.len()).unwrap_or(u32::MAX);
    let fit_text = if dont == 0 {
        format!("all {} fit", count(stats.total))
    } else {
        format!("{} of {} don't fit", count(dont), count(stats.total))
    };
    let mut notes = Vec::new();
    let kind = plan.spec.kind;
    // A keep choice stays shown with the way back (policy P).
    if kind == ColumnType::Text && plan.reading.keep_spaces {
        notes.push(Note {
            text: "Spaces around values kept".into(),
            action: Some("keep_spaces".into()),
            action_label: Some("Trim them".into()),
        });
    }
    if plan.reading.keep_as_written {
        match kind {
            ColumnType::SingleChoice | ColumnType::MultipleChoice => notes.push(Note {
            text: "Spellings kept apart".into(),
            action: Some("keep_as_written".into()),
            action_label: Some("Merge them".into()),
        }),
            ColumnType::Url => notes.push(Note {
            text: "Links kept as written".into(),
            action: Some("keep_as_written".into()),
            action_label: Some("Add https://".into()),
        }),
            ColumnType::Phone => notes.push(Note {
            text: "Phone numbers kept as written".into(),
            action: Some("keep_as_written".into()),
            action_label: Some("Tidy them".into()),
        }),
            _ => {}
        }
    }
    if kind == ColumnType::Text && stats.trimmed > 0 {
        notes.push(Note {
            text: if stats.trimmed == 1 {
                "1 value had spaces around it; trimmed".into()
            } else {
                format!(
                    "{} values had spaces around them; trimmed",
                    count(stats.trimmed)
                )
            },
            action: Some("keep_spaces".into()),
            action_label: Some("Keep them".into()),
        });
    }
    if matches!(
        kind,
        ColumnType::Number | ColumnType::Currency | ColumnType::Percent
    ) {
        let phrase = decimals_phrase(plan.spec.decimals);
        let text = if !plan.chosen.decimals && plan.defaults.decimals.as_most_cells_show {
            format!("{phrase}, as most cells show")
        } else {
            phrase
        };
        notes.push(Note {
            text,
            action: Some("decimals".into()),
            action_label: Some("Change".into()),
        });
    }
    if kind == ColumnType::Currency {
        let symbol = plan.spec.currency.map_or("₹", |c| c.symbol()).to_string();
        let text = if !plan.chosen.currency && plan.defaults.currency.as_most_cells_show {
            format!("{symbol}, as most cells show")
        } else {
            symbol
        };
        notes.push(Note {
            text,
            action: Some("currency".into()),
            action_label: Some("Change".into()),
        });
    }
    if kind == ColumnType::Percent && stats.plain_numbers > 0 {
        notes.push(if plan.reading.percent_fractions {
            Note {
                text: "Plain numbers read as fractions (0.125 = 12.5%)".into(),
                action: Some("percent_fractions".into()),
                action_label: Some("Read as percentages".into()),
            }
        } else {
            Note {
                text: "Plain numbers read as percentages (12.5 = 12.5%)".into(),
                action: Some("percent_fractions".into()),
                action_label: Some("Read as fractions".into()),
            }
        });
    }
    if matches!(kind, ColumnType::Date | ColumnType::DateTime) && stats.text_dates > 0 {
        notes.push(Note {
            text: format!(
                "Dates written as text read as {}",
                plan.reading.text_date_order.label()
            ),
            action: Some("date_order".into()),
            action_label: Some("Change".into()),
        });
    }
    if matches!(kind, ColumnType::SingleChoice | ColumnType::MultipleChoice) {
        for (spellings, kept) in &plan.merged_spellings {
            let others: Vec<&str> = spellings
                .iter()
                .filter(|s| *s != kept)
                .map(String::as_str)
                .collect();
            notes.push(Note {
                text: format!("{} and {kept} merged as {kept}", others.join(", ")),
                action: Some("keep_as_written".into()),
                action_label: Some("Keep them apart".into()),
            });
        }
    }
    if kind == ColumnType::Url && stats.https_added > 0 {
        notes.push(Note {
            text: if stats.https_added == 1 {
                "https:// added to 1 link".into()
            } else {
                format!("https:// added to {} links", count(stats.https_added))
            },
            action: Some("keep_as_written".into()),
            action_label: Some("Keep as written".into()),
        });
    }
    if kind == ColumnType::Phone {
        if stats.phones_tidied > 0 {
            notes.push(Note {
                text: if stats.phones_tidied == 1 {
                    "1 phone number tidied".into()
                } else {
                    format!("{} phone numbers tidied", count(stats.phones_tidied))
                },
                action: Some("keep_as_written".into()),
                action_label: Some("Keep as written".into()),
            });
        }
        if stats.phones_without_code > 0 && !plan.reading.keep_as_written {
            let code = cell_values::contact::dialling_code(&plan.reading.country)
                .map_or_else(String::new, |c| format!(" (+{c})"));
            notes.push(Note {
                text: format!(
                    "Phones without a code read as {}{code}",
                    cell_values::contact::country_name(&plan.reading.country)
                ),
                action: Some("phone_country".into()),
                action_label: Some("Change".into()),
            });
        }
    }
    if kind == ColumnType::DateTime {
        let shown = format!("Shown {}", plan.spec.time_shown_to.phrase());
        notes.push(Note {
            text: if !plan.chosen.time_shown_to && plan.defaults.time_shown_to.as_most_cells_show {
                format!("{shown}, as most cells show")
            } else {
                shown
            },
            action: Some("time_shown_to".into()),
            action_label: Some("Change".into()),
        });
        notes.push(Note {
            text: format!("Times read as {}", zone_label(plan.reading.time_zone)),
            action: Some("time_zone".into()),
            action_label: Some("Change".into()),
        });
    }
    ColumnView {
        position: plan.position,
        header: plan.header.clone(),
        name: plan.name.clone(),
        name_note: plan.name_note.clone(),
        skipped: plan.skipped,
        col_type: kind.label().to_string(),
        type_reason: if plan.chosen.kind {
            "Chosen by you".into()
        } else {
            plan.suggestion.reason.clone()
        },
        samples: stats.samples.clone(),
        fit: stats.total - dont,
        total: stats.total,
        fit_text,
        dont_fit: stats
            .dont_fit
            .iter()
            .map(|(row, value)| RowValue {
                row: *row,
                value: value.clone(),
            })
            .collect(),
        notes,
        required: plan.required,
        unique: plan.unique,
        key: plan.key,
        display: plan.display,
        decimals: plan.spec.decimals,
        currency: plan.spec.currency.map(|c| c.symbol().to_string()),
        time_shown_to: plan::precision_label(plan.spec.time_shown_to).to_string(),
        time_zone: plan.reading.time_zone.name().to_string(),
        keep_spaces: plan.reading.keep_spaces,
        options: plan.spec.options.clone(),
        date_order: matches!(kind, ColumnType::Date | ColumnType::DateTime)
            .then(|| plan.reading.text_date_order.label().to_string()),
        percent_fractions: plan.reading.percent_fractions,
        keep_as_written: plan.reading.keep_as_written,
        phone_country: plan.reading.country.clone(),
        link_to: plan.spec.link_to,
        blank_required: (stats.blank_required > 0)
            .then(|| format!("{} blank in a required column", count(stats.blank_required))),
        repeated: (stats.repeated > 0).then(|| {
            let noun = if plan.key { "key" } else { "value" };
            if stats.repeated == 1 {
                format!("1 repeated {noun}")
            } else {
                format!("{} repeated {noun}s", count(stats.repeated))
            }
        }),
        maps_to: plan.column_id.filter(|_| !plan.added && !plan.skipped),
        added: plan.added && !plan.skipped,
    }
}

fn first_rows(sheet: &Sheet) -> Vec<GridRow> {
    (1..=10u32)
        .map(|n| GridRow {
            number: n,
            cells: (0..sheet.width)
                .map(|c| {
                    sheet
                        .rows
                        .iter()
                        .find(|r| r.number == n)
                        .and_then(|r| r.cell(c))
                        .map(crate::spreadsheet::Cell::shown)
                        .unwrap_or_default()
                })
                .collect(),
        })
        .collect()
}

/// Rows that hold something below the header.
#[must_use]
pub fn rows_below_header(sheet: &Sheet, header_row: Option<u32>) -> usize {
    let above = header_row.map_or(0, |h| sheet.rows.iter().filter(|r| r.number <= h).count());
    sheet.filled_rows.saturating_sub(above)
}

/// Why I can't continue, for things the review checks.
#[must_use]
pub fn blocking(
    resolved: &Resolved,
    name_problem: Option<&String>,
    access: &Access,
) -> Vec<String> {
    let mut out = Vec::new();
    let rows = rows_below_header(&resolved.sheet, resolved.header_row);
    if rows > ROW_LIMIT {
        out.push(format!(
            "This sheet has {} rows; the limit is {} per import.",
            count(u32::try_from(rows).unwrap_or(u32::MAX)),
            count(u32::try_from(ROW_LIMIT).unwrap_or(u32::MAX))
        ));
    }
    for c in resolved.columns.iter().filter(|c| !c.skipped) {
        if c.name.chars().count() > NAME_LIMIT {
            out.push(format!(
                "The column name “{}” is longer than {NAME_LIMIT} characters. Rename it.",
                c.name
            ));
        }
    }
    if let (Destination::Existing(_), Some(table)) = (&resolved.destination, &resolved.table) {
        let kept: Vec<&ColumnPlan> = resolved.columns.iter().filter(|c| !c.skipped).collect();
        if kept.is_empty() {
            out.push("Every column is skipped.".into());
        }
        for t in &table.columns {
            let feeding: Vec<&&ColumnPlan> = kept
                .iter()
                .filter(|c| !c.added && c.column_id == Some(t.id))
                .collect();
            if feeding.len() > 1 {
                out.push(format!(
                    "{} and {} both go into {}; skip one.",
                    feeding[0].header, feeding[1].header, t.name
                ));
            }
        }
        let mode = &resolved.mode;
        if mode.offered.is_empty() {
            out.push(format!("You can't add records to {} or edit them.", table.table.name));
        } else if mode.mode != Mode::Add && mode.match_column.is_none() {
            out.push("Choose a column to match rows on.".into());
        } else if let Some(c) = mode.match_column {
            let name = table.columns.iter().find(|t| t.id == c).map_or("", |t| t.name.as_str());
            if !kept.iter().any(|p| !p.added && p.column_id == Some(c)) {
                out.push(format!("Rows match on {name}, so the file needs a column for it."));
            }
        }
        return out;
    }
    if let Some(p) = name_problem {
        out.push(p.clone());
    }
    if resolved.table_name.is_empty() {
        out.push("Give the new table a name.".into());
    }
    if !access.can_create_tables(resolved.module.id) {
        out.push(format!(
            "You can't create tables in {}.",
            resolved.module.name
        ));
    }
    if resolved.columns.iter().all(|c| c.skipped) {
        out.push("Every column is skipped.".into());
    }
    out
}

/// The review for an upload and my choices so far.
///
/// # Errors
/// 404 for an upload that isn't mine; 400 for a file problem.
pub async fn review(
    ctx: &AppContext,
    user: &users::Model,
    access: &Access,
    upload_pid: &str,
    choices: &ImportChoices,
    browser: &BrowserSettings,
) -> Result<Review> {
    let (resolved, summary) = resolve(ctx, user, access, upload_pid, choices, browser).await?;
    let analysis = analyse(&ctx.db, &resolved).await?;

    let taken =
        table_design::find_by_name(&ctx.db, resolved.module.id, &resolved.table_name).await?;
    let name_problem = taken.as_ref().map(|t| {
        format!(
            "{} already has a table called {}.",
            resolved.module.name, t.name
        )
    });
    let blocking = blocking(&resolved, name_problem.as_ref(), access);
    let modules = modules::Entity::find()
        .order_by_asc(modules::Column::Name)
        .all(&ctx.db)
        .await?
        .into_iter()
        .filter(|m| access.can_create_tables(m.id))
        .map(|m| NamedRef {
            id: m.id,
            name: m.name,
        })
        .collect();

    let mut preview = plan::preview(&analysis, &resolved.columns, resolved.table.is_some());
    preview.left_out = plan::left_out(&resolved.sheet, resolved.header_row);
    let can_import = blocking.is_empty() && !analysis.rows.is_empty();
    Ok(Review {
        upload: UploadView {
            id: resolved.upload.pid.to_string(),
            file_name: resolved.upload.file_name.clone(),
            sheets: summary
                .sheets
                .iter()
                .map(|s| SheetView {
                    name: s.name.clone(),
                    hidden: s.hidden,
                })
                .collect(),
            chosen_sheet: summary.chosen.clone(),
        },
        sheet: resolved.sheet_name.clone(),
        first_rows: first_rows(&resolved.sheet),
        width: resolved.sheet.width,
        header_row: resolved.header_row,
        header_chosen_by_you: choices.header.is_some(),
        destination: DestinationView {
            kind: match &resolved.destination {
                Destination::New => "new".into(),
                Destination::Existing(_) => "existing".into(),
            },
            table: match &resolved.destination {
                Destination::New => None,
                Destination::Existing(c) => Some(c.view()),
            },
            candidates: resolved.candidates.iter().map(Candidate::view).collect(),
            module: NamedRef {
                id: resolved.module.id,
                name: resolved.module.name.clone(),
            },
            table_name: resolved.table_name.clone(),
            table_name_chosen_by_you: choices.table_name.is_some(),
            new_offered: access.can_create_tables(resolved.module.id),
            name_problem,
            // V13: only someone who can view the table is offered it.
            existing_offer: taken
                .filter(|t| access.can(t.id, Right::View))
                .map(|t| NamedRef {
                    id: t.id,
                    name: t.name,
                }),
            modules,
        },
        columns: resolved
            .columns
            .iter()
            .zip(&analysis.stats)
            .map(|(p, s)| column_view(p, s))
            .collect(),
        types: TYPES_OFFERED
            .iter()
            .map(|t| t.label().to_string())
            .collect(),
        link_targets: link_targets(&ctx.db, access).await?,
        table_columns: resolved
            .table
            .as_ref()
            .map(|t| {
                t.columns
                    .iter()
                    .map(|c| TableColumnView {
                        id: c.id,
                        name: c.name.clone(),
                        col_type: c.spec.kind.label().to_string(),
                        required: c.required,
                        unique: c.unique,
                        key: c.key,
                    })
                    .collect()
            })
            .unwrap_or_default(),
        can_add_columns: resolved
            .table
            .as_ref()
            .is_some_and(|t| access.can(t.table.id, Right::ChangeColumns)),
        mode: resolved.table.as_ref().map(|_| ModeView {
            mode: resolved.mode.mode.name().into(),
            chosen_by_you: resolved.mode.chosen_by_you,
            offered: resolved
                .mode
                .offered
                .iter()
                .map(|m| NamedMode {
                    mode: m.name().into(),
                    label: m.label().into(),
                })
                .collect(),
            match_column: resolved.mode.match_column,
            match_columns: resolved
                .mode
                .match_columns
                .iter()
                .map(|(id, name)| NamedRef {
                    id: *id,
                    name: name.clone(),
                })
                .collect(),
        }),
        preview,
        blocking,
        can_import,
    })
}

/// The destination's columns for this import.
#[must_use]
pub fn dest(resolved: &Resolved) -> Vec<plan::DestColumn> {
    match &resolved.table {
        None => plan::dest_new(&resolved.columns),
        Some(t) => plan::dest_existing(t, &resolved.columns),
    }
}

/// Reads every cell on the blocking pool, then checks the table's rules
/// against the table as it is now.
///
/// # Errors
/// If the blocking task or the database fails.
pub async fn analyse<C: sea_orm::ConnectionTrait>(db: &C, resolved: &Resolved) -> Result<Analysis> {
    let sheet = resolved.sheet.clone();
    let header_row = resolved.header_row;
    let columns = resolved.columns.clone();
    let viewer = resolved.me.time_zone;
    let links = resolved.links.clone();
    let dest = dest(resolved);
    let dest_for_read = dest.clone();
    let reads = tokio::task::spawn_blocking(move || {
        plan::read_rows(&sheet, header_row, &columns, &dest_for_read, &links, viewer)
    })
    .await
    .map_err(|e| Error::Message(e.to_string()))?;
    Ok(match &resolved.table {
        None => plan::decide(reads, &resolved.columns, &dest, &NoExistingValues, None),
        Some(table) => {
            decide_existing(db, table, &resolved.columns, &dest, reads, resolved.mode.mode, resolved.mode.match_column)
                .await?
        }
    })
}

/// Decides every row against an existing table as it is now: the
/// "already exists" answers and, when updating, the records rows match.
///
/// # Errors
/// On a database error.
pub async fn decide_existing<C: sea_orm::ConnectionTrait>(
    db: &C,
    table: &table_design::TableDef,
    columns: &[ColumnPlan],
    dest: &[plan::DestColumn],
    reads: plan::Reads,
    mode: Mode,
    match_column: Option<i64>,
) -> std::result::Result<Analysis, sea_orm::DbErr> {
    use crate::models::{records, table_rules::Checked};
    let cells: Vec<&[Checked]> = reads.rows.iter().map(|r| r.cells.as_slice()).collect();
    let existing = records::existing(db, table, &cells).await?;
    let m = match_column
        .filter(|_| mode != Mode::Add)
        .and_then(|id| table.columns.iter().position(|c| c.id == id));
    let Some(m) = m else {
        return Ok(plan::decide(reads, columns, dest, &existing, None));
    };
    let values: Vec<&crate::spreadsheet::cell_values::Value> =
        reads.rows.iter().filter_map(|r| r.cells.get(m)?.value()).collect();
    let found = records::records_by(db, table, m, &values).await?;
    let matching = plan::Matching {
        mode,
        column: m,
        table: table.table.name.clone(),
        records: &found,
    };
    Ok(plan::decide(reads, columns, dest, &existing, Some(&matching)))
}

/// The modules list as named refs (used by the upload screen).
///
/// # Errors
/// On a database error.
pub async fn creatable_modules(db: &DatabaseConnection, access: &Access) -> Result<Vec<NamedRef>> {
    Ok(modules::Entity::find()
        .filter(modules::Column::Id.is_not_null())
        .order_by_asc(modules::Column::Name)
        .all(db)
        .await?
        .into_iter()
        .filter(|m| access.can_create_tables(m.id))
        .map(|m| NamedRef {
            id: m.id,
            name: m.name,
        })
        .collect())
}

/// Tables a column can link to: live tables I can view.
async fn link_targets(db: &DatabaseConnection, access: &Access) -> Result<Vec<TableRefView>> {
    use crate::models::_entities::tables;
    let names: HashMap<i64, String> = modules::Entity::find()
        .all(db)
        .await?
        .into_iter()
        .map(|m| (m.id, m.name))
        .collect();
    Ok(tables::Entity::find()
        .filter(tables::Column::DeletedAt.is_null())
        .order_by_asc(tables::Column::Name)
        .all(db)
        .await?
        .into_iter()
        .filter(|t| access.can(t.id, Right::View))
        .map(|t| TableRefView {
            id: t.id,
            module: names.get(&t.module_id).cloned().unwrap_or_default(),
            name: t.name,
            matching: String::new(),
        })
        .collect())
}
