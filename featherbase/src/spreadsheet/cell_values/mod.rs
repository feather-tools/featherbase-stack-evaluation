//! Reading cell values (value parsing): how each column type reads a cell.
//!
//! One interface for every caller (import, rows to fix, later the grid):
//! [`read`] a cell into a column with the reading choices made for it, and
//! [`display`] a stored value the way the column shows it. Each type's rules
//! live once, in its own file; `looks_like` (used only to suggest a type)
//! sits beside `read` where the two differ.

pub mod choices;
pub mod contact;
pub mod dates;
pub mod defaults;
pub mod display;
pub mod keys;
pub mod numbers;
pub mod percent;
pub mod reasons;
pub mod text;
pub mod yes_no;

use bigdecimal::BigDecimal;
use chrono::{DateTime, NaiveDate, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

pub use self::{display::display, reasons::Reason};
use super::{
    formats::{Currency, DateOrder, TimePrecision},
    workbook::{Cell, Held},
};

/// The column types.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ColumnType {
    #[serde(rename = "Text")]
    Text,
    #[serde(rename = "Long text")]
    LongText,
    #[serde(rename = "Whole number")]
    WholeNumber,
    #[serde(rename = "Number")]
    Number,
    #[serde(rename = "Currency")]
    Currency,
    #[serde(rename = "Percent")]
    Percent,
    #[serde(rename = "Yes/No")]
    YesNo,
    #[serde(rename = "Date")]
    Date,
    #[serde(rename = "Date & time")]
    DateTime,
    #[serde(rename = "Single choice")]
    SingleChoice,
    #[serde(rename = "Multiple choice")]
    MultipleChoice,
    #[serde(rename = "Email")]
    Email,
    #[serde(rename = "URL")]
    Url,
    #[serde(rename = "Phone")]
    Phone,
    #[serde(rename = "Link")]
    Link,
}

impl ColumnType {
    pub const ALL: [Self; 15] = [
        Self::Text,
        Self::LongText,
        Self::WholeNumber,
        Self::Number,
        Self::Currency,
        Self::Percent,
        Self::YesNo,
        Self::Date,
        Self::DateTime,
        Self::SingleChoice,
        Self::MultipleChoice,
        Self::Email,
        Self::Url,
        Self::Phone,
        Self::Link,
    ];

    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Text => "Text",
            Self::LongText => "Long text",
            Self::WholeNumber => "Whole number",
            Self::Number => "Number",
            Self::Currency => "Currency",
            Self::Percent => "Percent",
            Self::YesNo => "Yes/No",
            Self::Date => "Date",
            Self::DateTime => "Date & time",
            Self::SingleChoice => "Single choice",
            Self::MultipleChoice => "Multiple choice",
            Self::Email => "Email",
            Self::Url => "URL",
            Self::Phone => "Phone",
            Self::Link => "Link",
        }
    }

    #[must_use]
    pub fn from_label(label: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|t| t.label() == label)
    }

    /// Whether the column's key/unique values are compared as normalised text.
    #[must_use]
    pub fn is_textual(self) -> bool {
        matches!(
            self,
            Self::Text
                | Self::LongText
                | Self::Email
                | Self::Url
                | Self::Phone
                | Self::SingleChoice
        )
    }
}

/// Decimal places: Excel's General (as stored), or fixed.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "kind", content = "places")]
pub enum Decimals {
    General,
    Places(u32),
}

/// What a column is, as far as reading and showing values goes.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ColumnSpec {
    pub kind: ColumnType,
    pub decimals: Decimals,
    pub currency: Option<Currency>,
    /// How dates are shown (from the cells' format, V8).
    pub date_display: DateOrder,
    pub time_shown_to: TimePrecision,
    /// The options of a Single or Multiple choice column.
    #[serde(default)]
    pub options: Vec<String>,
    /// For a Link column: the table it links to.
    #[serde(default)]
    pub link_to: Option<i64>,
}

impl ColumnSpec {
    #[must_use]
    pub fn of(kind: ColumnType) -> Self {
        Self {
            kind,
            decimals: Decimals::General,
            currency: None,
            date_display: DateOrder::DayMonth,
            time_shown_to: TimePrecision::Minutes,
            options: Vec::new(),
            link_to: None,
        }
    }
}

/// The choices a column was read with: made for me, shown, overridable.
#[derive(Clone, Debug, PartialEq)]
pub struct ReadingChoices {
    pub time_zone: Tz,
    /// Order for dates written as text.
    pub text_date_order: DateOrder,
    pub keep_spaces: bool,
    /// Phone numbers without a code are read as this country's.
    pub country: String,
    /// Plain numbers into Percent read as fractions (0.125 = 12.5%).
    pub percent_fractions: bool,
    /// Links and phone numbers kept as written (no https://, no tidying).
    pub keep_as_written: bool,
}

impl Default for ReadingChoices {
    fn default() -> Self {
        Self {
            time_zone: Tz::UTC,
            text_date_order: DateOrder::DayMonth,
            keep_spaces: false,
            country: "IN".into(),
            percent_fractions: false,
            keep_as_written: false,
        }
    }
}

/// A stored value, typed, so nothing downstream re-parses strings.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "t", content = "v")]
pub enum Value {
    Text(String),
    Whole(i64),
    Decimal(BigDecimal),
    YesNo(bool),
    Date(NaiveDate),
    /// A moment, kept to the millisecond.
    Instant(DateTime<Utc>),
    /// Multiple choice: the options chosen, with their spellings.
    Choices(Vec<String>),
    /// A link: the id of the linked record.
    Link(i64),
}

/// Something done to a value on the way in, counted on the review.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Tidy {
    TrimmedSpaces,
    HttpsAdded,
    PhoneTidied,
}

/// The result of reading one cell into one column.
#[derive(Clone, Debug, PartialEq)]
pub enum Reading {
    Blank,
    Fits { value: Value, tidy: Option<Tidy> },
    DoesNotFit(Reason),
}

impl Reading {
    fn fits(value: Value) -> Self {
        Self::Fits { value, tidy: None }
    }
}

/// Reads a cell (or no cell) into a column.
#[must_use]
pub fn read(cell: Option<&Cell>, column: &ColumnSpec, how: &ReadingChoices) -> Reading {
    let Some(cell) = cell else {
        return Reading::Blank;
    };
    match &cell.held {
        Held::FormulaWithoutValue => return Reading::DoesNotFit(Reason::NoSavedValue),
        Held::Error(_) => return Reading::DoesNotFit(Reason::ExcelError),
        Held::Text(s) if s.contains('\0') => return Reading::DoesNotFit(Reason::BadCharacter),
        _ => {}
    }
    match column.kind {
        ColumnType::Text | ColumnType::LongText => text::read(cell, column, how),
        ColumnType::WholeNumber | ColumnType::Number | ColumnType::Currency => {
            numbers::read(cell, column)
        }
        ColumnType::Date | ColumnType::DateTime => dates::read(cell, column, how),
        ColumnType::Percent => percent::read(cell, how),
        ColumnType::YesNo => yes_no::read(cell),
        ColumnType::SingleChoice | ColumnType::MultipleChoice => choices::read(cell, column),
        ColumnType::Email => contact::read_email(cell),
        ColumnType::Url => contact::read_url(cell, how),
        ColumnType::Phone => contact::read_phone(cell, how),
        // Links read against their table: slice 3.
        ColumnType::Link => text::read(cell, &ColumnSpec::of(ColumnType::Text), how),
    }
}

/// How a Link value finds its record (key column first, then display
/// column, ignoring letter case; never by the record's id).
pub trait LinkLookup {
    fn find(&self, text: &str) -> LinkMatch;
    /// The linked table's name, for messages.
    fn table_name(&self) -> &str;
    /// How a linked record shows (its display column, else its key).
    fn label(&self, id: i64) -> Option<String>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LinkMatch {
    One(i64),
    Several,
    None,
}

/// Reads a cell into a Link column.
#[must_use]
pub fn read_link(
    cell: Option<&Cell>,
    column: &ColumnSpec,
    how: &ReadingChoices,
    links: &dyn LinkLookup,
) -> Reading {
    let _ = (column, how);
    let Some(cell) = cell else {
        return Reading::Blank;
    };
    if matches!(cell.held, Held::FormulaWithoutValue) {
        return Reading::DoesNotFit(Reason::NoSavedValue);
    }
    if matches!(cell.held, Held::Error(_)) {
        return Reading::DoesNotFit(Reason::ExcelError);
    }
    let text = cell.shown();
    if text.trim().is_empty() {
        return Reading::Blank;
    }
    let table = links.table_name().to_string();
    match links.find(&text) {
        LinkMatch::One(id) => Reading::fits(Value::Link(id)),
        LinkMatch::Several => Reading::DoesNotFit(Reason::SeveralMatches { table }),
        LinkMatch::None => Reading::DoesNotFit(Reason::NoMatch { table }),
    }
}

/// The value written in the file, for messages and rows to fix.
#[must_use]
pub fn as_written(cell: &Cell) -> String {
    cell.shown()
}
