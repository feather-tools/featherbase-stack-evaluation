//! The import plan, decided over the whole file before anything is written:
//! what each column is (chosen for me, then my overrides), how each cell
//! reads, and what each row will do. Pure: the preview and the run both call
//! it, so they can only differ because the table changed in between.

use std::collections::{HashMap, HashSet};

use chrono_tz::Tz;

use super::{header, links::LinkIndex, suggest::Suggestion};
use crate::models::table_design::TableDef;
pub use crate::models::table_rules::{Matching, Mode, Outcome};
use crate::models::table_rules::{self, Checked, RuleColumn, RuleRow};
use crate::{
    dtos::imports::ColumnChoice,
    spreadsheet::{
        cell_values::{
            self, defaults::ColumnDefaults, reasons::Problem, ColumnSpec,
            ColumnType, Decimals, LinkLookup, NoLinks, Reading, ReadingChoices, Reason, Tidy, Value,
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
    pub date_order: bool,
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
    /// Choice spellings merged into one option: (spellings, kept).
    pub merged_spellings: Vec<(Vec<String>, String)>,
    /// The table column it goes into: an existing table's mapped column, or
    /// (once created) the column made for it.
    pub column_id: Option<i64>,
    /// It becomes a new column (every kept column of a new table; "Add as a
    /// new column" into an existing table).
    pub added: bool,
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
            let date_order = choice
                .and_then(|c| c.date_order.as_deref())
                .and_then(|o| serde_json::from_value::<DateOrder>(serde_json::json!(o)).ok());
            let text_order = date_order.unwrap_or_else(|| {
                cell_values::dates::text_order(cells.iter().copied(), me.date_order)
            });
            let has_date_cells = cells
                .iter()
                .any(|c| cell_values::dates::local_in(c).is_some());
            let keep_as_written = choice.and_then(|c| c.keep_as_written).unwrap_or(false);
            let (options, merged_spellings) =
                if matches!(kind, ColumnType::SingleChoice | ColumnType::MultipleChoice) {
                    cell_values::choices::options_from(cells.iter().copied(), kind, keep_as_written)
                } else {
                    (Vec::new(), Vec::new())
                };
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
                    date_display: if has_date_cells {
                        defaults.date_display
                    } else {
                        text_order
                    },
                    time_shown_to: time_shown_to.unwrap_or(defaults.time_shown_to.value),
                    options,
                    link_to: choice.and_then(|c| c.link_to),
                },
                reading: ReadingChoices {
                    time_zone: zone.unwrap_or(me.time_zone),
                    text_date_order: text_order,
                    keep_spaces: choice.and_then(|c| c.keep_spaces).unwrap_or(false),
                    country: choice
                        .and_then(|c| c.phone_country.clone())
                        .map_or_else(|| me.country.clone(), |c| c.to_ascii_uppercase()),
                    percent_fractions: choice.and_then(|c| c.percent_fractions).unwrap_or(false),
                    keep_as_written,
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
                    date_order: date_order.is_some(),
                },
                merged_spellings,
                column_id: None,
                added: !choice.and_then(|c| c.skip).unwrap_or(false),
            }
        })
        .collect();

    // A name another kept column already has (ignoring letter case) gets " (2)".
    // Columns keeping their header name are placed first, so the one I
    // renamed onto an existing name is the one that gets " (2)".
    let renamed = |p: &ColumnPlan| {
        by_position
            .get(&p.position)
            .is_some_and(|c| c.name.is_some())
    };
    let mut order: Vec<usize> = (0..plans.len()).filter(|i| !plans[*i].skipped).collect();
    order.sort_by_key(|i| renamed(&plans[*i]));
    let mut taken: Vec<String> = Vec::new();
    let mut names: Vec<String> = Vec::new();
    for i in order {
        let plan = &mut plans[i];
        let unique = header::unique_name(&plan.name, &taken);
        if unique != plan.name {
            // Named as the other column is, not as I typed it.
            let lower = plan.name.to_lowercase();
            let other = names
                .iter()
                .find(|n| n.to_lowercase() == lower)
                .cloned()
                .unwrap_or_else(|| plan.name.clone());
            plan.name_note = Some(format!(
                "Saved as “{unique}”: another column is called {other}."
            ));
            plan.name = unique;
        }
        taken.push(plan.name.to_lowercase());
        names.push(plan.name.clone());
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

/// Resolves each file column for an existing table: mapped to the table
/// column with the same name (ignoring letter case and all spaces) or the
/// one I chose, added as a new column when I asked and may, else skipped.
/// A mapped column takes its type and rules from the table; how its cells
/// read (date order, time zone, phone country, kept as written) stays mine.
#[must_use]
pub fn resolve_existing_columns(
    sheet: &Sheet,
    header_row: Option<u32>,
    choices: &[ColumnChoice],
    table: &TableDef,
    can_add_columns: bool,
    me: &UserSettings,
) -> Vec<ColumnPlan> {
    let by_position: HashMap<u32, &ColumnChoice> =
        choices.iter().map(|c| (c.position, c)).collect();
    let key = |n: &str| super::destination::name_key(n);
    let mut plans = resolve_new_columns(sheet, header_row, choices, None, me);
    let mut taken: Vec<String> = table.columns.iter().map(|c| c.name.to_lowercase()).collect();
    for plan in &mut plans {
        let choice = by_position.get(&plan.position).copied();
        plan.added = false;
        plan.display = false;
        plan.name_note = None;
        if choice.and_then(|c| c.skip).unwrap_or(false) {
            plan.skipped = true;
            continue;
        }
        if choice.and_then(|c| c.add_column).unwrap_or(false) && can_add_columns {
            // A new column: optional, never the key, named apart from the
            // table's columns.
            plan.added = true;
            plan.skipped = false;
            plan.required = false;
            plan.unique = false;
            plan.key = false;
            let unique = header::unique_name(&plan.name, &taken);
            if unique != plan.name {
                let lower = plan.name.to_lowercase();
                let other = table
                    .columns
                    .iter()
                    .find(|c| c.name.to_lowercase() == lower)
                    .map_or_else(|| plan.name.clone(), |c| c.name.clone());
                plan.name_note = Some(format!(
                    "Saved as “{unique}”: another column is called {other}."
                ));
                plan.name = unique;
            }
            taken.push(plan.name.to_lowercase());
            continue;
        }
        let target = choice
            .and_then(|c| c.map_to)
            .and_then(|id| table.columns.iter().find(|c| c.id == id))
            .or_else(|| table.columns.iter().find(|c| key(&c.name) == key(&plan.header)));
        match target {
            Some(t) => {
                plan.skipped = false;
                plan.column_id = Some(t.id);
                plan.name = t.name.clone();
                plan.spec = t.spec.clone();
                plan.required = t.required;
                plan.unique = t.unique;
                plan.key = t.key;
                plan.suggestion = Suggestion {
                    kind: t.spec.kind,
                    reason: format!("{}'s column", table.table.name),
                };
                plan.chosen = Chosen::default();
                plan.merged_spellings = Vec::new();
            }
            None => plan.skipped = true,
        }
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

pub use crate::models::table_rules::{key_of, ExistingValues, NoExistingValues};

/// What one row of the file will do.
#[derive(Clone, Debug)]
pub struct PlannedRow {
    pub number: u32,
    /// Per destination column (the table's order), the value read, if any.
    pub values: Vec<Option<Value>>,
    /// Value problems first, then table-rule problems, each in column order.
    pub problems: Vec<Problem>,
    /// The file's cells as held (value and format), by file column; kept
    /// only for a row that waits in Rows to fix.
    pub held: Vec<(u32, crate::spreadsheet::HeldCell)>,
    /// What it will do once it fits.
    pub outcome: Outcome,
    /// For a row that waits: "add" or "update", and the record it matched.
    pub action: &'static str,
    pub matched: Option<i64>,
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
    pub https_added: u32,
    pub phones_tidied: u32,
    /// Plain numbers (for Percent's "read as percentages" note).
    pub plain_numbers: u32,
    /// Dates written as text (for the order note).
    pub text_dates: u32,
    /// Phone numbers without a country code.
    pub phones_without_code: u32,
    pub blank_required: u32,
    pub repeated: u32,
}

#[derive(Clone, Debug)]
pub struct Analysis {
    pub rows: Vec<PlannedRow>,
    /// Per `ColumnPlan`, same order.
    pub stats: Vec<ColumnStats>,
}

/// One column of the destination, in the table's order: a new table's
/// kept columns, or an existing table's columns followed by those added.
#[derive(Clone, Debug)]
pub struct DestColumn {
    pub name: String,
    pub required: bool,
    pub unique: bool,
    /// The file column (index into the plans) whose values go here.
    pub source: Option<usize>,
}

/// A new table's columns: the kept file columns, in order.
#[must_use]
pub fn dest_new(columns: &[ColumnPlan]) -> Vec<DestColumn> {
    columns
        .iter()
        .enumerate()
        .filter(|(_, c)| !c.skipped)
        .map(|(i, c)| DestColumn {
            name: c.name.clone(),
            required: c.required,
            unique: c.unique,
            source: Some(i),
        })
        .collect()
}

/// An existing table's columns, each fed by the file column mapped to it
/// (if any), then the file columns added as new ones.
#[must_use]
pub fn dest_existing(table: &TableDef, columns: &[ColumnPlan]) -> Vec<DestColumn> {
    let mut out: Vec<DestColumn> = table
        .columns
        .iter()
        .map(|t| DestColumn {
            name: t.name.clone(),
            required: t.required,
            unique: t.unique,
            source: columns
                .iter()
                .position(|c| !c.skipped && !c.added && c.column_id == Some(t.id)),
        })
        .collect();
    out.extend(
        columns
            .iter()
            .enumerate()
            .filter(|(_, c)| !c.skipped && c.added)
            .map(|(i, c)| DestColumn {
                name: c.name.clone(),
                required: false,
                unique: false,
                source: Some(i),
            }),
    );
    out
}

/// Every cell of the file read with the one reader, before the table's rules.
#[derive(Clone, Debug)]
pub struct Reads {
    pub rows: Vec<RowRead>,
    /// Per `ColumnPlan`, same order.
    pub stats: Vec<ColumnStats>,
}

#[derive(Clone, Debug)]
pub struct RowRead {
    pub number: u32,
    /// Per destination column.
    pub values: Vec<Option<Value>>,
    pub cells: Vec<Checked>,
    pub written: Vec<Option<String>>,
    /// Value problems, in file column order.
    pub problems: Vec<Problem>,
    pub held: Vec<(u32, crate::spreadsheet::HeldCell)>,
}

/// Reads every cell (the one reader), into the destination's columns.
#[must_use]
pub fn read_rows(
    sheet: &Sheet,
    header_row: Option<u32>,
    columns: &[ColumnPlan],
    dest: &[DestColumn],
    links: &HashMap<u32, LinkIndex>,
    viewer: Tz,
) -> Reads {
    let data = data_rows(sheet, header_row);
    let mut stats: Vec<ColumnStats> = columns.iter().map(|_| ColumnStats::default()).collect();
    let mut rows = Vec::with_capacity(data.len());
    for row in &data {
        // Per file column: the value, how it checks, and as written.
        let mut per_plan: Vec<(Option<Value>, Checked, Option<String>)> =
            Vec::with_capacity(columns.len());
        let mut problems = Vec::new();
        for (i, col) in columns.iter().enumerate() {
            let cell = row.cell(col.position);
            let written = cell.map(Cell::written);
            if col.skipped {
                per_plan.push((None, Checked::Blank, written));
                continue;
            }
            let s = &mut stats[i];
            s.total += 1;
            if let Some(c) = cell {
                match col.spec.kind {
                    ColumnType::Percent if cell_values::percent::is_plain_number(c) => {
                        s.plain_numbers += 1;
                    }
                    ColumnType::Date | ColumnType::DateTime
                        if cell_values::dates::is_text_date(c) =>
                    {
                        s.text_dates += 1;
                    }
                    ColumnType::Phone if !c.shown().trim().starts_with('+') => {
                        s.phones_without_code += 1;
                    }
                    _ => {}
                }
            }
            let link_index: Option<&LinkIndex> = links.get(&col.position);
            let lookup: &dyn LinkLookup = match link_index {
                Some(ix) => ix,
                None => &NoLinks,
            };
            match cell_values::read(cell, &col.spec, &col.reading, lookup) {
                Reading::Blank => per_plan.push((None, Checked::Blank, written)),
                Reading::Fits { value, tidy } => {
                    match tidy {
                        Some(Tidy::TrimmedSpaces) => s.trimmed += 1,
                        Some(Tidy::HttpsAdded) => s.https_added += 1,
                        Some(Tidy::PhoneTidied) => s.phones_tidied += 1,
                        None => {}
                    }
                    if s.samples.len() < 3 {
                        s.samples.push(match (&value, link_index) {
                            (Value::Link(id), Some(ix)) => ix.label(*id).unwrap_or_default(),
                            _ => cell_values::display(&value, &col.spec, viewer),
                        });
                    }
                    per_plan.push((Some(value.clone()), Checked::Value(value), written));
                }
                Reading::DoesNotFit(reason) => {
                    let w = written.clone().unwrap_or_default();
                    if s.samples.len() < 3 {
                        s.samples.push(w.clone());
                    }
                    s.dont_fit.push((row.number, w.clone()));
                    problems.push(Problem {
                        column: col.name.clone(),
                        value: Some(w),
                        reason,
                    });
                    per_plan.push((None, Checked::Misfit, written));
                }
            }
        }
        let mut values = Vec::with_capacity(dest.len());
        let mut cells = Vec::with_capacity(dest.len());
        let mut written = Vec::with_capacity(dest.len());
        for d in dest {
            match d.source.and_then(|i| per_plan.get(i)) {
                Some((v, c, w)) => {
                    values.push(v.clone());
                    cells.push(c.clone());
                    written.push(w.clone());
                }
                None => {
                    values.push(None);
                    cells.push(Checked::Blank);
                    written.push(None);
                }
            }
        }
        rows.push(RowRead {
            number: row.number,
            values,
            cells,
            written,
            problems,
            held: row.cells.iter().map(|(c, cell)| (*c, cell.to_held())).collect(),
        });
    }
    Reads { rows, stats }
}

/// Checks every row with the table's rules (the one rule checker), matching
/// it to a record when updating, and decides what it will do.
#[must_use]
pub fn decide(
    reads: Reads,
    columns: &[ColumnPlan],
    dest: &[DestColumn],
    existing: &dyn ExistingValues,
    matching: Option<&Matching<'_>>,
) -> Analysis {
    let Reads { rows: reads, mut stats } = reads;
    let rule_columns: Vec<RuleColumn> = dest
        .iter()
        .map(|d| RuleColumn {
            name: d.name.clone(),
            required: d.required,
            unique: d.unique,
        })
        .collect();
    let rule_rows: Vec<RuleRow<'_>> = reads
        .iter()
        .map(|r| RuleRow {
            number: r.number,
            cells: &r.cells,
            written: &r.written,
        })
        .collect();
    let decided = table_rules::decide(&rule_columns, &rule_rows, existing, matching);
    let rows = reads
        .into_iter()
        .zip(decided)
        .map(|(mut r, d)| {
            for p in &d.problems {
                if let Some(i) = columns.iter().position(|c| !c.skipped && c.name == p.column) {
                    match p.reason {
                        Reason::Blank => stats[i].blank_required += 1,
                        Reason::AlsoInRow { .. } => stats[i].repeated += 1,
                        _ => {}
                    }
                }
            }
            r.problems.extend(d.problems);
            let held = if r.problems.is_empty() { Vec::new() } else { r.held };
            PlannedRow {
                number: r.number,
                values: r.values,
                problems: r.problems,
                held,
                outcome: d.outcome,
                action: d.action,
                matched: d.matched,
            }
        })
        .collect();
    Analysis { rows, stats }
}

/// A new table's plan: read, then the rules (nothing is in the table yet).
#[must_use]
pub fn analyse(
    sheet: &Sheet,
    header_row: Option<u32>,
    columns: &[ColumnPlan],
    existing: &dyn ExistingValues,
    links: &HashMap<u32, LinkIndex>,
    viewer: Tz,
) -> Analysis {
    let dest = dest_new(columns);
    let reads = read_rows(sheet, header_row, columns, &dest, links, viewer);
    decide(reads, columns, &dest, existing, None)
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

/// More updates than this need the count typed before the import starts.
pub const CONFIRM_ABOVE: u32 = 1_000;

/// The preview's counts line, Import button and update warning.
#[must_use]
pub fn preview(
    analysis: &Analysis,
    columns: &[ColumnPlan],
    into_existing: bool,
) -> crate::dtos::imports::PreviewView {
    let total = u32::try_from(analysis.rows.len()).unwrap_or(u32::MAX);
    let to_fix_rows: Vec<u32> = analysis
        .rows
        .iter()
        .filter(|r| !r.fits())
        .map(|r| r.number)
        .collect();
    let to_fix = u32::try_from(to_fix_rows.len()).unwrap_or(u32::MAX);
    let fitting = |f: fn(&Outcome) -> bool| {
        u32::try_from(analysis.rows.iter().filter(|r| r.fits() && f(&r.outcome)).count()).unwrap_or(u32::MAX)
    };
    let will_add = fitting(|o| matches!(o, Outcome::Add));
    let will_update = fitting(|o| matches!(o, Outcome::Update { .. }));
    let unchanged = fitting(|o| matches!(o, Outcome::Unchanged { .. }));
    let mut parts = Vec::new();
    if will_add > 0 {
        parts.push(format!("{} will be added", count(will_add)));
    }
    if will_update > 0 {
        parts.push(format!("{} will be updated", count(will_update)));
    }
    if unchanged > 0 {
        parts.push(format!("{} unchanged", count(unchanged)));
    }
    if to_fix > 0 {
        parts.push(format!("{} will go to Rows to fix", count(to_fix)));
    }
    let none_fits = to_fix == total && total > 0;
    let counts_text = match (none_fits, into_existing) {
        (true, false) => format!(
            "No rows would be added; all {} would go to Rows to fix.",
            count(total)
        ),
        (true, true) => format!(
            "No rows would be added or updated; all {} would go to Rows to fix.",
            count(total)
        ),
        (false, _) => parts.join(" · "),
    };
    let button_label = match (none_fits, into_existing) {
        (true, false) => format!(
            "Create the table and send {} rows to Rows to fix",
            count(total)
        ),
        (true, true) => format!("Send {} rows to Rows to fix", count(total)),
        _ if will_add + will_update == 1 => "Import 1 row".to_string(),
        _ => format!("Import {} rows", count(will_add + will_update)),
    };
    let warning = match will_update {
        0 => None,
        1 => Some("1 row will be updated. Undo can't restore its old values.".to_string()),
        n => Some(format!(
            "{} rows will be updated. Undo can't restore their old values.",
            count(n)
        )),
    };
    crate::dtos::imports::PreviewView {
        will_add,
        will_update,
        unchanged,
        to_fix,
        counts_text,
        groups: group_problems(analysis, columns),
        left_out: None,
        warning,
        button_label,
        confirm_count: (will_update > CONFIRM_ABOVE).then_some(will_update),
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
