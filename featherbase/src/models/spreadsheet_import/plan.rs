//! The import plan, decided over the whole file before anything is written:
//! what each column is (chosen for me, then my overrides), how each cell
//! reads, and what each row will do. Pure: the preview and the run both call
//! it, so they can only differ because the table changed in between.

use std::collections::{HashMap, HashSet};

use chrono_tz::Tz;

use super::{header, suggest::Suggestion};
use crate::{
    dtos::imports::ColumnChoice,
    spreadsheet::{
        cell_values::{
            self, defaults::ColumnDefaults, keys::normalise_key, reasons::Problem, ColumnSpec,
            ColumnType, Decimals, Reading, ReadingChoices, Reason, Tidy, Value,
        },
        formats::{Currency, DateOrder, TimePrecision},
        Cell, Sheet, SheetRow,
    },
};

/// The importing person's own settings (profile, else browser).
#[derive(Clone, Debug)]
pub struct UserSettings {
    pub time_zone: Tz,
    pub date_order: DateOrder,
    pub country: String,
}

/// A friendly name for a time zone, for "Times read as <zone>".
#[must_use]
pub fn zone_label(tz: Tz) -> String {
    match tz.name() {
        "Asia/Kolkata" | "Asia/Calcutta" => "India Standard Time".into(),
        "Asia/Colombo" => "Sri Lanka Standard Time".into(),
        "UTC" | "Etc/UTC" | "Etc/GMT" | "GMT" => "UTC".into(),
        other => other.to_string(),
    }
}

/// Which of a column's settings I chose myself.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Chosen {
    pub kind: bool,
    pub decimals: bool,
    pub currency: bool,
    pub time_shown_to: bool,
    pub time_zone: bool,
}

/// One file column, resolved: what it becomes and how it is read.
#[derive(Clone, Debug)]
pub struct ColumnPlan {
    /// Zero-based file column.
    pub position: u32,
    pub header: String,
    pub name: String,
    pub name_note: Option<String>,
    pub skipped: bool,
    pub spec: ColumnSpec,
    pub reading: ReadingChoices,
    pub required: bool,
    pub unique: bool,
    pub key: bool,
    pub display: bool,
    pub suggestion: Suggestion,
    pub defaults: ColumnDefaults,
    pub chosen: Chosen,
}

/// Resolves each file column for a new table: the suggestion and the
/// settings from its cells, then whatever I changed.
#[must_use]
pub fn resolve_new_columns(
    sheet: &Sheet,
    header_row: Option<u32>,
    choices: &[ColumnChoice],
    display_choice: Option<u32>,
    me: &UserSettings,
) -> Vec<ColumnPlan> {
    let headers = header::names(sheet, header_row);
    let data = data_rows(sheet, header_row);
    let by_position: HashMap<u32, &ColumnChoice> =
        choices.iter().map(|c| (c.position, c)).collect();

    let mut plans: Vec<ColumnPlan> = headers
        .iter()
        .enumerate()
        .map(|(i, header)| {
            let position = u32::try_from(i).unwrap_or(u32::MAX);
            let choice = by_position.get(&position).copied();
            let cells: Vec<&Cell> = data.iter().filter_map(|r| r.cell(position)).collect();
            let suggestion = super::suggest::suggest(&cells);
            let chosen_kind = choice
                .and_then(|c| c.col_type.as_deref())
                .and_then(ColumnType::from_label);
            let kind = chosen_kind.unwrap_or(suggestion.kind);
            let defaults = cell_values::defaults::infer(cells.iter().copied(), kind, &me.country);
            let decimals = choice.and_then(|c| c.decimals);
            let currency = choice.and_then(|c| c.currency);
            let time_shown_to = choice.and_then(|c| c.time_shown_to);
            let zone = choice
                .and_then(|c| c.time_zone.as_deref())
                .and_then(|z| z.parse::<Tz>().ok());
            let key = choice.and_then(|c| c.key).unwrap_or(false);
            ColumnPlan {
                position,
                header: header.clone(),
                name: choice
                    .and_then(|c| c.name.clone())
                    .map_or_else(|| header.clone(), |n| n.trim().to_string()),
                name_note: None,
                skipped: choice.and_then(|c| c.skip).unwrap_or(false),
                spec: ColumnSpec {
                    kind,
                    decimals: decimals.unwrap_or(defaults.decimals.value),
                    currency: Some(currency.unwrap_or(defaults.currency.value)),
                    date_display: defaults.date_display,
                    time_shown_to: time_shown_to.unwrap_or(defaults.time_shown_to.value),
                },
                reading: ReadingChoices {
                    time_zone: zone.unwrap_or(me.time_zone),
                    text_date_order: me.date_order,
                    keep_spaces: choice.and_then(|c| c.keep_spaces).unwrap_or(false),
                    country: me.country.clone(),
                },
                required: key || choice.and_then(|c| c.required).unwrap_or(false),
                unique: key || choice.and_then(|c| c.unique).unwrap_or(false),
                key,
                display: false,
                suggestion,
                defaults,
                chosen: Chosen {
                    kind: chosen_kind.is_some(),
                    decimals: decimals.is_some(),
                    currency: currency.is_some(),
                    time_shown_to: time_shown_to.is_some(),
                    time_zone: zone.is_some(),
                },
            }
        })
        .collect();

    // A name another kept column already has (ignoring letter case) gets " (2)".
    let mut taken: Vec<String> = Vec::new();
    for plan in plans.iter_mut().filter(|p| !p.skipped) {
        let unique = header::unique_name(&plan.name, &taken);
        if unique != plan.name {
            plan.name_note = Some(format!(
                "Saved as “{unique}”: another column is called {}.",
                plan.name
            ));
            plan.name = unique;
        }
        taken.push(plan.name.to_lowercase());
    }

    // The display column: my choice, else the first Text column that isn't
    // the key, else the key, else the first column.
    let kept: Vec<usize> = (0..plans.len()).filter(|i| !plans[*i].skipped).collect();
    let display = display_choice
        .and_then(|p| kept.iter().copied().find(|i| plans[*i].position == p))
        .or_else(|| {
            kept.iter()
                .copied()
                .find(|i| plans[*i].spec.kind == ColumnType::Text && !plans[*i].key)
        })
        .or_else(|| kept.iter().copied().find(|i| plans[*i].key))
        .or_else(|| kept.first().copied());
    if let Some(i) = display {
        plans[i].display = true;
    }
    plans
}

/// The rows below the header (all rows when there is none).
#[must_use]
pub fn data_rows(sheet: &Sheet, header_row: Option<u32>) -> Vec<&SheetRow> {
    sheet
        .rows
        .iter()
        .filter(|r| header_row.is_none_or(|h| r.number > h))
        .collect()
}

/// Values already in the table, for "already exists" (none for a new table).
pub trait ExistingValues {
    fn exists(&self, column_position: u32, key: &str) -> bool;
}

pub struct NoExistingValues;
impl ExistingValues for NoExistingValues {
    fn exists(&self, _: u32, _: &str) -> bool {
        false
    }
}

/// The comparable form of a key or unique value.
#[must_use]
pub fn key_of(value: &Value) -> String {
    match value {
        Value::Text(s) => normalise_key(s),
        Value::Decimal(d) => d.normalized().to_string(),
        Value::Whole(i) => i.to_string(),
        Value::YesNo(b) => b.to_string(),
        Value::Date(d) => d.to_string(),
        Value::Instant(t) => t.timestamp_millis().to_string(),
    }
}

/// What one row of the file will do.
#[derive(Clone, Debug)]
pub struct PlannedRow {
    pub number: u32,
    /// Per kept column (in `ColumnPlan` order), the value read, if any.
    pub values: Vec<Option<Value>>,
    /// Value problems first, then table-rule problems, each in column order.
    pub problems: Vec<Problem>,
    /// The file's cells as written, by file column.
    pub original: Vec<(u32, String)>,
}

impl PlannedRow {
    #[must_use]
    pub fn fits(&self) -> bool {
        self.problems.is_empty()
    }
}

/// What the review shows for one column.
#[derive(Clone, Debug, Default)]
pub struct ColumnStats {
    pub total: u32,
    pub dont_fit: Vec<(u32, String)>,
    pub samples: Vec<String>,
    pub trimmed: u32,
    pub blank_required: u32,
    pub repeated: u32,
}

#[derive(Clone, Debug)]
pub struct Analysis {
    pub rows: Vec<PlannedRow>,
    /// Per `ColumnPlan`, same order.
    pub stats: Vec<ColumnStats>,
}

/// Reads every cell and decides every row.
#[must_use]
pub fn analyse(
    sheet: &Sheet,
    header_row: Option<u32>,
    columns: &[ColumnPlan],
    existing: &dyn ExistingValues,
    viewer: Tz,
) -> Analysis {
    let data = data_rows(sheet, header_row);
    let mut stats: Vec<ColumnStats> = columns.iter().map(|_| ColumnStats::default()).collect();
    let mut seen: Vec<HashMap<String, u32>> = columns.iter().map(|_| HashMap::new()).collect();
    let mut rows = Vec::with_capacity(data.len());

    for row in data {
        let mut values = Vec::with_capacity(columns.len());
        let mut value_problems = Vec::new();
        let mut rule_problems = Vec::new();
        for (i, col) in columns.iter().enumerate() {
            if col.skipped {
                values.push(None);
                continue;
            }
            let cell = row.cell(col.position);
            let s = &mut stats[i];
            s.total += 1;
            let value = match cell_values::read(cell, &col.spec, &col.reading) {
                Reading::Blank => None,
                Reading::Fits { value, tidy } => {
                    if tidy == Some(Tidy::TrimmedSpaces) {
                        s.trimmed += 1;
                    }
                    if s.samples.len() < 3 {
                        s.samples
                            .push(cell_values::display(&value, &col.spec, viewer));
                    }
                    Some(value)
                }
                Reading::DoesNotFit(reason) => {
                    let written = cell.map(Cell::shown).unwrap_or_default();
                    if s.samples.len() < 3 {
                        s.samples.push(written.clone());
                    }
                    s.dont_fit.push((row.number, written.clone()));
                    value_problems.push(Problem {
                        column: col.name.clone(),
                        value: Some(written),
                        reason,
                    });
                    values.push(None);
                    continue;
                }
            };
            match &value {
                None if col.required => {
                    s.blank_required += 1;
                    rule_problems.push(Problem {
                        column: col.name.clone(),
                        value: None,
                        reason: Reason::Blank,
                    });
                }
                Some(v) if col.unique => {
                    let k = key_of(v);
                    if let Some(first) = seen[i].get(&k) {
                        s.repeated += 1;
                        rule_problems.push(Problem {
                            column: col.name.clone(),
                            value: cell.map(Cell::shown),
                            reason: Reason::AlsoInRow { row: *first },
                        });
                    } else {
                        seen[i].insert(k.clone(), row.number);
                        if existing.exists(col.position, &k) {
                            rule_problems.push(Problem {
                                column: col.name.clone(),
                                value: cell.map(Cell::shown),
                                reason: Reason::AlreadyExists,
                            });
                        }
                    }
                }
                _ => {}
            }
            values.push(value);
        }
        value_problems.extend(rule_problems);
        rows.push(PlannedRow {
            number: row.number,
            values,
            problems: value_problems,
            original: row
                .cells
                .iter()
                .map(|(c, cell)| (*c, cell.shown()))
                .collect(),
        });
    }
    Analysis { rows, stats }
}

/// Rows the import leaves out: above the header, and empty rows among the data.
#[must_use]
pub fn left_out(sheet: &Sheet, header_row: Option<u32>) -> Option<String> {
    let filled: HashSet<u32> = sheet.rows.iter().map(|r| r.number).collect();
    let last = sheet.rows.last().map_or(0, |r| r.number);
    let start = header_row.map_or(1, |h| h + 1);
    let empty = (start..=last).filter(|n| !filled.contains(n)).count();
    let above = match header_row {
        Some(1) | None => None,
        Some(2) => Some("Row 1 above the header".to_string()),
        Some(h) => Some(format!("Rows 1–{} above the header", h - 1)),
    };
    let empties = match empty {
        0 => None,
        1 => Some("1 empty row".to_string()),
        n => Some(format!("{n} empty rows")),
    };
    match (above, empties) {
        (None, None) => None,
        (Some(a), None) => Some(format!(
            "{a} {} not imported",
            if header_row == Some(2) { "is" } else { "are" }
        )),
        (None, Some(e)) => Some(format!(
            "{e} {} not imported",
            if empty == 1 { "is" } else { "are" }
        )),
        (Some(a), Some(e)) => Some(format!("{a} and {e} are not imported")),
    }
}

/// Numbers with thousands separators.
#[must_use]
pub fn count(n: u32) -> String {
    cell_values::display::group(&n.to_string())
}

/// The preview's counts line and Import button, for a new table.
#[must_use]
pub fn preview_new_table(
    analysis: &Analysis,
    columns: &[ColumnPlan],
) -> crate::dtos::imports::PreviewView {
    let total = u32::try_from(analysis.rows.len()).unwrap_or(u32::MAX);
    let to_fix_rows: Vec<u32> = analysis
        .rows
        .iter()
        .filter(|r| !r.fits())
        .map(|r| r.number)
        .collect();
    let to_fix = u32::try_from(to_fix_rows.len()).unwrap_or(u32::MAX);
    let will_add = total - to_fix;
    let mut parts = Vec::new();
    if will_add > 0 {
        parts.push(format!("{} will be added", count(will_add)));
    }
    if to_fix > 0 {
        parts.push(format!("{} will go to Rows to fix", count(to_fix)));
    }
    let counts_text = if will_add == 0 && total > 0 {
        format!(
            "No rows would be added; all {} would go to Rows to fix.",
            count(total)
        )
    } else {
        parts.join(" · ")
    };
    let button_label = if will_add == 0 && total > 0 {
        format!(
            "Create the table and send {} rows to Rows to fix",
            count(total)
        )
    } else if will_add == 1 {
        "Import 1 row".to_string()
    } else {
        format!("Import {} rows", count(will_add))
    };
    crate::dtos::imports::PreviewView {
        will_add,
        will_update: 0,
        unchanged: 0,
        to_fix,
        counts_text,
        groups: group_problems(analysis, columns),
        left_out: None,
        warning: None,
        button_label,
        to_fix_rows,
    }
}

/// "<column>: <reason> (<count>)", value problems before table rules, each
/// in column order.
#[must_use]
pub fn group_problems(analysis: &Analysis, columns: &[ColumnPlan]) -> Vec<String> {
    let order: HashMap<&str, usize> = columns
        .iter()
        .enumerate()
        .map(|(i, c)| (c.name.as_str(), i))
        .collect();
    let mut counts: HashMap<(bool, usize, String, String), u32> = HashMap::new();
    for problem in analysis.rows.iter().flat_map(|r| &r.problems) {
        let idx = order
            .get(problem.column.as_str())
            .copied()
            .unwrap_or(usize::MAX);
        *counts
            .entry((
                problem.reason.is_table_rule(),
                idx,
                problem.column.clone(),
                problem.reason.group_text(),
            ))
            .or_default() += 1;
    }
    let mut groups: Vec<_> = counts.into_iter().collect();
    groups.sort();
    groups
        .into_iter()
        .map(|((_, _, column, reason), n)| format!("{column}: {reason} ({n})"))
        .collect()
}

/// Settings shown on a column that a person reads in notes.
#[must_use]
pub fn decimals_phrase(decimals: Decimals) -> String {
    match decimals {
        Decimals::General => "No fixed decimal places".into(),
        Decimals::Places(1) => "1 decimal place".into(),
        Decimals::Places(n) => format!("{n} decimal places"),
    }
}

#[must_use]
pub fn currency_symbol(c: Option<Currency>) -> Option<String> {
    c.map(|c| c.symbol().to_string())
}

#[must_use]
pub fn precision_label(p: TimePrecision) -> &'static str {
    match p {
        TimePrecision::Minutes => "minutes",
        TimePrecision::Seconds => "seconds",
        TimePrecision::Milliseconds => "milliseconds",
    }
}
