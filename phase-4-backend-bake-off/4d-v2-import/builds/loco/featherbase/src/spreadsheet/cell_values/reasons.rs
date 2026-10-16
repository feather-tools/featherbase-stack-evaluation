//! Why a value doesn't fit, worded exactly as the spec's table.

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::spreadsheet::formats::{Currency, DateOrder};

#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "kind")]
pub enum Reason {
    TooLong,
    HasDecimals,
    NotWholeNumber,
    NotNumber,
    TooManyDecimals { currency: Currency },
    NotPercentage,
    NotDate,
    NotDateInOrder { order: DateOrder },
    NotYesNo,
    NotOption,
    NotEmail,
    NotUrl,
    NotPhone,
    NoMatch { table: String },
    SeveralMatches { table: String },
    NoSavedValue,
    ExcelError,
    OtherCurrency { found: Currency, expected: Currency },
    BadCharacter,
    // Table rules: listed after a row's value problems.
    Blank,
    AlsoInRow { row: u32 },
    AlreadyExists,
    KeyNoMatch { table: String },
    /// The record changed after the row was checked (another save won).
    ChangedMeanwhile,
}

impl Reason {
    /// Table-rule problems come after value problems in a row and in the
    /// preview's groups.
    #[must_use]
    pub fn is_table_rule(&self) -> bool {
        matches!(
            self,
            Self::Blank
                | Self::AlsoInRow { .. }
                | Self::AlreadyExists
                | Self::KeyNoMatch { .. }
                | Self::ChangedMeanwhile
        )
    }

    /// The wording used to group the preview ("is also in row <n>" groups
    /// whatever the row).
    #[must_use]
    pub fn group_text(&self) -> String {
        match self {
            Self::AlsoInRow { .. } => "is also in an earlier row".into(),
            other => other.to_string(),
        }
    }
}

impl fmt::Display for Reason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TooLong => write!(f, "is longer than 255 characters"),
            Self::HasDecimals => write!(f, "has decimals"),
            Self::NotWholeNumber => write!(f, "isn't a whole number"),
            Self::NotNumber => write!(f, "isn't a number"),
            Self::TooManyDecimals { currency } => {
                write!(f, "has more decimals than {} allows", currency.symbol())
            }
            Self::NotPercentage => write!(f, "isn't a percentage"),
            Self::NotDate => write!(f, "isn't a date"),
            Self::NotDateInOrder { order } => write!(f, "isn't a date in {} order", order.label()),
            Self::NotYesNo => write!(f, "isn't yes or no"),
            Self::NotOption => write!(f, "isn't one of the options"),
            Self::NotEmail => write!(f, "isn't an email address"),
            Self::NotUrl => write!(f, "isn't a web address"),
            Self::NotPhone => write!(f, "isn't a phone number"),
            Self::NoMatch { table } | Self::KeyNoMatch { table } => {
                write!(f, "matches no row in {table}")
            }
            Self::SeveralMatches { table } => write!(f, "matches more than one row in {table}"),
            Self::NoSavedValue => write!(f, "has no saved value"),
            Self::ExcelError => write!(f, "is an Excel error"),
            Self::OtherCurrency { found, expected } => {
                write!(f, "is in {}, not {}", found.symbol(), expected.symbol())
            }
            Self::BadCharacter => write!(f, "has a character that can't be stored"),
            Self::Blank => write!(f, "is blank"),
            Self::AlsoInRow { row } => write!(f, "is also in row {row}"),
            Self::AlreadyExists => write!(f, "already exists"),
            Self::ChangedMeanwhile => write!(f, "was changed by someone else meanwhile; check the row again"),
        }
    }
}

/// One problem in a row: "<column>: “<value>” <reason>", or
/// "<column>: <reason>" when the cell is blank.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Problem {
    pub column: String,
    pub value: Option<String>,
    pub reason: Reason,
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.value {
            Some(v) if !v.is_empty() => write!(f, "{}: “{}” {}", self.column, v, self.reason),
            _ => write!(f, "{}: {}", self.column, self.reason),
        }
    }
}
