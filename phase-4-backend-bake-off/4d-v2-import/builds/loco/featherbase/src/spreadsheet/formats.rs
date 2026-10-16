//! What an Excel number-format code means for us: is it a percent, a currency,
//! how many decimals, which date order, how precise a time. Parsed once per
//! distinct code with `ssfmt`, whose renderer also gives "the text Excel shows".

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use ssfmt::ast::{DatePart, FormatPart};

/// The currencies the spec recognises. Messages use the symbol.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Currency {
    #[serde(rename = "₹")]
    Rupee,
    #[serde(rename = "$")]
    Dollar,
    #[serde(rename = "€")]
    Euro,
    #[serde(rename = "£")]
    Pound,
    #[serde(rename = "¥")]
    Yen,
}

impl Currency {
    #[must_use]
    pub fn symbol(self) -> &'static str {
        match self {
            Self::Rupee => "₹",
            Self::Dollar => "$",
            Self::Euro => "€",
            Self::Pound => "£",
            Self::Yen => "¥",
        }
    }

    /// The decimals the currency is usually written with.
    #[must_use]
    pub fn usual_decimals(self) -> u32 {
        match self {
            Self::Yen => 0,
            _ => 2,
        }
    }

    /// Reads a symbol or abbreviation as written in a cell or format code.
    #[must_use]
    pub fn from_marker(marker: &str) -> Option<Self> {
        let m = marker.trim().trim_end_matches('.');
        match m {
            "₹" => Some(Self::Rupee),
            m if m.eq_ignore_ascii_case("rs") || m.eq_ignore_ascii_case("inr") => Some(Self::Rupee),
            "$" => Some(Self::Dollar),
            m if m.eq_ignore_ascii_case("usd") || m.eq_ignore_ascii_case("us$") => {
                Some(Self::Dollar)
            }
            "€" => Some(Self::Euro),
            m if m.eq_ignore_ascii_case("eur") => Some(Self::Euro),
            "£" => Some(Self::Pound),
            m if m.eq_ignore_ascii_case("gbp") => Some(Self::Pound),
            "¥" | "￥" => Some(Self::Yen),
            m if m.eq_ignore_ascii_case("jpy") => Some(Self::Yen),
            _ => None,
        }
    }

    /// The currency a person's country uses, for a column changed to Currency
    /// whose cells carry none.
    #[must_use]
    pub fn for_country(country: &str) -> Self {
        match country.to_ascii_uppercase().as_str() {
            "US" => Self::Dollar,
            "GB" => Self::Pound,
            "JP" => Self::Yen,
            "DE" | "FR" | "IT" | "ES" | "NL" | "IE" | "PT" | "BE" | "AT" | "FI" | "GR" => {
                Self::Euro
            }
            _ => Self::Rupee,
        }
    }
}

/// Day/month order of a date, as shown or as read from text.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum DateOrder {
    #[serde(rename = "day/month")]
    DayMonth,
    #[serde(rename = "month/day")]
    MonthDay,
    #[serde(rename = "year/month/day")]
    YearMonthDay,
}

impl DateOrder {
    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::DayMonth => "day/month",
            Self::MonthDay => "month/day",
            Self::YearMonthDay => "year/month/day",
        }
    }
}

/// How precisely a time is shown. Seconds and milliseconds are always kept.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum TimePrecision {
    #[serde(rename = "minutes")]
    Minutes,
    #[serde(rename = "seconds")]
    Seconds,
    #[serde(rename = "milliseconds")]
    Milliseconds,
}

impl TimePrecision {
    #[must_use]
    pub fn phrase(self) -> &'static str {
        match self {
            Self::Minutes => "to the minute",
            Self::Seconds => "to the second",
            Self::Milliseconds => "to the millisecond",
        }
    }
}

/// The meaning of a cell's format code.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum FormatKind {
    General,
    Number {
        decimals: u32,
        thousands: bool,
    },
    Percent {
        decimals: u32,
    },
    Currency {
        currency: Currency,
        decimals: u32,
    },
    Date {
        order: DateOrder,
        time: Option<TimePrecision>,
    },
    /// A time of day or a duration with no date part.
    Time,
    /// `@`: the cell is text.
    Text,
    /// Anything else, such as `00000`; the renderer still shows it right.
    Other,
}

/// A format code and what it means. Shared by every cell with that code.
#[derive(Debug, PartialEq)]
pub struct CellFormat {
    pub code: String,
    pub kind: FormatKind,
    parsed: Option<ssfmt::NumberFormat>,
}

impl CellFormat {
    #[must_use]
    pub fn general() -> Arc<Self> {
        Arc::new(Self::parse("General"))
    }

    #[must_use]
    pub fn parse(code: &str) -> Self {
        let parsed = ssfmt::NumberFormat::parse(code).ok();
        let kind = parsed
            .as_ref()
            .map_or(FormatKind::General, |p| classify(code, p));
        Self {
            code: code.to_string(),
            kind,
            parsed,
        }
    }

    /// The text Excel shows for a number with this format.
    #[must_use]
    pub fn render(&self, value: f64, is_1904: bool) -> String {
        let opts = ssfmt::FormatOptions {
            date_system: if is_1904 {
                ssfmt::DateSystem::Date1904
            } else {
                ssfmt::DateSystem::Date1900
            },
            ..Default::default()
        };
        match &self.parsed {
            Some(p) => p.format(value, &opts),
            None => crate::spreadsheet::cell_values::display::general_number_f64(value),
        }
    }
}

fn classify(code: &str, parsed: &ssfmt::NumberFormat) -> FormatKind {
    let trimmed = code.trim();
    if trimmed.eq_ignore_ascii_case("general") || trimmed.is_empty() {
        return FormatKind::General;
    }
    let Some(section) = parsed.sections().first() else {
        return FormatKind::General;
    };
    if section.has_text_placeholder() && !section.parts.iter().any(FormatPart::is_numeric_part) {
        return FormatKind::Text;
    }
    if section.has_date_parts() {
        return classify_date(&section.parts);
    }
    if section
        .parts
        .iter()
        .any(|p| matches!(p, FormatPart::Elapsed(_)))
    {
        return FormatKind::Time;
    }
    let decimals = count_decimals(&section.parts);
    if section.has_percent() {
        return FormatKind::Percent { decimals };
    }
    if let Some(currency) = find_currency(&section.parts) {
        return FormatKind::Currency { currency, decimals };
    }
    if section
        .parts
        .iter()
        .any(|p| matches!(p, FormatPart::GeneralNumber))
    {
        return FormatKind::General;
    }
    let digits: Vec<_> = section
        .parts
        .iter()
        .filter(|p| matches!(p, FormatPart::Digit(_)))
        .collect();
    // A plain number format: digits, an optional decimal point and grouping.
    // Leading-zero codes such as "00000" are "Other": they change how the
    // number reads as text, so a Text column must take the shown text.
    let integer_zeros = section
        .parts
        .iter()
        .take_while(|p| !matches!(p, FormatPart::DecimalPoint))
        .filter(|p| matches!(p, FormatPart::Digit(ssfmt::ast::DigitPlaceholder::Zero)))
        .count();
    if digits.is_empty() || integer_zeros > 1 {
        return FormatKind::Other;
    }
    let only_number_parts = section.parts.iter().all(|p| {
        matches!(
            p,
            FormatPart::Digit(_)
                | FormatPart::DecimalPoint
                | FormatPart::ThousandsSeparator
                | FormatPart::Skip(_)
                | FormatPart::Fill(_)
        ) || matches!(p, FormatPart::Literal(s) if s.trim().is_empty() || s == "-" || s == "(" || s == ")")
    });
    if !only_number_parts {
        return FormatKind::Other;
    }
    let thousands = section
        .parts
        .iter()
        .any(|p| matches!(p, FormatPart::ThousandsSeparator));
    FormatKind::Number {
        decimals,
        thousands,
    }
}

fn count_decimals(parts: &[FormatPart]) -> u32 {
    let mut after_point = false;
    let mut n = 0u32;
    for p in parts {
        match p {
            FormatPart::DecimalPoint => after_point = true,
            FormatPart::Digit(_) if after_point => n += 1,
            FormatPart::Percent | FormatPart::Scientific { .. } => {}
            _ if after_point && !matches!(p, FormatPart::Digit(_)) => {
                if matches!(p, FormatPart::Literal(_) | FormatPart::Locale(_)) {
                    break;
                }
            }
            _ => {}
        }
    }
    n
}

fn find_currency(parts: &[FormatPart]) -> Option<Currency> {
    for p in parts {
        match p {
            FormatPart::Locale(code) => {
                if let Some(c) = code.currency.as_deref().and_then(Currency::from_marker) {
                    return Some(c);
                }
            }
            FormatPart::Literal(s) | FormatPart::EscapedLiteral(s) => {
                if let Some(c) = Currency::from_marker(s) {
                    return Some(c);
                }
                for ch in s.chars() {
                    if let Some(c) = Currency::from_marker(&ch.to_string()) {
                        return Some(c);
                    }
                }
            }
            _ => {}
        }
    }
    None
}

fn classify_date(parts: &[FormatPart]) -> FormatKind {
    let mut day_at = None;
    let mut month_at = None;
    let mut year_at = None;
    let mut time = None;
    for (i, p) in parts.iter().enumerate() {
        if let FormatPart::DatePart(d) = p {
            match d {
                DatePart::Day | DatePart::Day2 => day_at = day_at.or(Some(i)),
                DatePart::Month
                | DatePart::Month2
                | DatePart::MonthAbbr
                | DatePart::MonthFull
                | DatePart::MonthLetter => month_at = month_at.or(Some(i)),
                DatePart::Year2 | DatePart::Year3 | DatePart::Year4 => {
                    year_at = year_at.or(Some(i));
                }
                DatePart::Hour | DatePart::Hour2 | DatePart::Minute | DatePart::Minute2 => {
                    time = time.max(Some(TimePrecision::Minutes));
                }
                DatePart::Second | DatePart::Second2 => {
                    time = time.max(Some(TimePrecision::Seconds));
                }
                DatePart::SubSecond(_) => time = time.max(Some(TimePrecision::Milliseconds)),
                _ => {}
            }
        }
    }
    let order = match (day_at, month_at, year_at) {
        (Some(d), Some(m), Some(y)) if y < m && y < d => DateOrder::YearMonthDay,
        (Some(d), Some(m), _) if m < d => DateOrder::MonthDay,
        (Some(_), Some(_), _) => DateOrder::DayMonth,
        (None, Some(m), Some(y)) if y < m => DateOrder::YearMonthDay,
        (None, Some(_), _) => DateOrder::DayMonth,
        (None, None, _) if time.is_some() => return FormatKind::Time,
        _ => DateOrder::DayMonth,
    };
    FormatKind::Date { order, time }
}
