//! Date and Date & time: the date and time the cell holds, to the
//! millisecond (Excel's float noise rounded away). The cell's format sets only
//! how the value is shown. A date and time with no zone is read in the
//! importing person's time zone. A time fits a Date column only at midnight.

use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime, NaiveTime, Offset, TimeZone, Utc};
use chrono_tz::Tz;

use super::{ColumnSpec, ColumnType, Reading, ReadingChoices, Reason, Value};
use crate::spreadsheet::{
    formats::{DateOrder, FormatKind},
    workbook::{Cell, Held},
};

/// An Excel serial as a local date and time, rounded to the millisecond.
#[must_use]
pub fn from_serial(serial: f64, is_1904: bool) -> Option<NaiveDateTime> {
    let edt = calamine::ExcelDateTime::new(serial, calamine::ExcelDateTimeType::DateTime, is_1904);
    let (y, mo, d, h, mi, s, ms) = edt.to_ymd_hms_milli();
    let date = NaiveDate::from_ymd_opt(i32::from(y), u32::from(mo), u32::from(d))?;
    let time =
        NaiveTime::from_hms_milli_opt(u32::from(h), u32::from(mi), u32::from(s), u32::from(ms))?;
    Some(date.and_time(time))
}

/// The local date-time a cell holds, if it holds one.
#[must_use]
pub fn local_in(cell: &Cell) -> Option<NaiveDateTime> {
    match (&cell.held, &cell.format.kind) {
        (Held::DateTime(n), _) | (Held::Number(n), FormatKind::Date { .. }) => {
            from_serial(*n, cell.is_1904)
        }
        _ => None,
    }
}

/// A local time read in a zone: an ambiguous time is the earlier instant, a
/// time inside a daylight-saving gap the instant just after the gap.
#[must_use]
pub fn in_zone(local: NaiveDateTime, tz: Tz) -> DateTime<Utc> {
    match tz.from_local_datetime(&local) {
        chrono::LocalResult::Single(t) | chrono::LocalResult::Ambiguous(t, _) => {
            t.with_timezone(&Utc)
        }
        chrono::LocalResult::None => {
            let before = tz
                .from_local_datetime(&(local - Duration::hours(3)))
                .earliest()
                .map_or(0, |t| t.offset().fix().local_minus_utc());
            Utc.from_utc_datetime(&(local - Duration::seconds(i64::from(before))))
        }
    }
}

/// The local date-time a text cell spells in an order, or why not.
fn local_from_text(s: &str, order: DateOrder) -> Result<NaiveDateTime, Reason> {
    let Some(parts) = text_date(s) else {
        return Err(Reason::NotDate);
    };
    match parts.date_in(order) {
        Some(d) => Ok(d.and_time(parts.time.unwrap_or(NaiveTime::MIN))),
        None if parts.evidence().is_some() => Err(Reason::NotDateInOrder { order }),
        None => Err(Reason::NotDate),
    }
}

#[must_use]
pub fn read(cell: &Cell, column: &ColumnSpec, how: &ReadingChoices) -> Reading {
    let local = match (&cell.held, local_in(cell)) {
        (_, Some(l)) => l,
        (Held::Text(s), None) => match local_from_text(s, how.text_date_order) {
            Ok(l) => l,
            Err(reason) => return Reading::DoesNotFit(reason),
        },
        _ => return Reading::DoesNotFit(Reason::NotDate),
    };
    if column.kind == ColumnType::Date {
        return if local.time() == NaiveTime::MIN {
            Reading::fits(Value::Date(local.date()))
        } else {
            Reading::DoesNotFit(Reason::NotDate)
        };
    }
    Reading::fits(Value::Instant(in_zone(local, how.time_zone)))
}

/// Suggesting Date: a date cell, or a date written as text.
#[must_use]
pub fn looks_like_date(cell: &Cell) -> bool {
    local_in(cell).is_some()
        || matches!(&cell.held, Held::Text(s) if text_date(s).is_some_and(|d| {
            d.date_in(DateOrder::DayMonth).is_some() || d.date_in(DateOrder::MonthDay).is_some()
        }))
}

/// Suggesting Date & time: a date cell with a time, held or shown.
#[must_use]
pub fn looks_like_date_time(cell: &Cell) -> bool {
    let shows_time = matches!(cell.format.kind, FormatKind::Date { time: Some(_), .. });
    local_in(cell).is_some_and(|l| shows_time || l.time() != NaiveTime::MIN)
        || matches!(&cell.held, Held::Text(s) if text_date(s).is_some_and(|d| d.time.is_some()))
}

/// A date written as text, before an order is applied.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TextDate {
    /// The first and second numbers of d/m/y or m/d/y; for ISO, month and day.
    pub first: u32,
    pub second: u32,
    pub year: i32,
    pub iso: bool,
    pub time: Option<NaiveTime>,
}

fn text_date_pattern() -> &'static regex::Regex {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| {
        regex::Regex::new(
            r"^\s*(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2}))(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?\s*$",
        )
        .expect("pattern")
    })
}

/// The parts of a date written as text, if it is one.
#[must_use]
pub fn text_date(s: &str) -> Option<TextDate> {
    let c = text_date_pattern().captures(s)?;
    let num = |i: usize| c.get(i).and_then(|m| m.as_str().parse::<u32>().ok());
    let time = match num(7) {
        Some(h) => {
            let ms = c.get(10).map_or(0, |m| {
                let digits = format!("{:0<3}", m.as_str());
                digits.parse::<u32>().unwrap_or(0)
            });
            Some(NaiveTime::from_hms_milli_opt(
                h,
                num(8)?,
                num(9).unwrap_or(0),
                ms,
            )?)
        }
        None => None,
    };
    if let Some(y) = c.get(1) {
        return Some(TextDate {
            first: num(2)?,
            second: num(3)?,
            year: y.as_str().parse().ok()?,
            iso: true,
            time,
        });
    }
    let year_text = c.get(6)?.as_str();
    let mut year: i32 = year_text.parse().ok()?;
    if year_text.len() == 2 {
        year += if year < 50 { 2000 } else { 1900 };
    }
    Some(TextDate {
        first: num(4)?,
        second: num(5)?,
        year,
        iso: false,
        time,
    })
}

impl TextDate {
    /// The date in an order, if it is a real date in that order.
    #[must_use]
    pub fn date_in(&self, order: DateOrder) -> Option<NaiveDate> {
        let (month, day) = if self.iso {
            (self.first, self.second)
        } else {
            match order {
                DateOrder::MonthDay => (self.first, self.second),
                _ => (self.second, self.first),
            }
        };
        NaiveDate::from_ymd_opt(self.year, month, day)
    }

    /// Which order this value proves, if only one fits.
    #[must_use]
    pub fn evidence(&self) -> Option<DateOrder> {
        if self.iso {
            return None;
        }
        match (
            self.date_in(DateOrder::DayMonth).is_some(),
            self.date_in(DateOrder::MonthDay).is_some(),
        ) {
            (true, false) => Some(DateOrder::DayMonth),
            (false, true) => Some(DateOrder::MonthDay),
            _ => None,
        }
    }
}

/// One order for a column of text dates: the one its unambiguous values
/// show (the majority on contradiction), else my own order.
#[must_use]
pub fn text_order<'a>(cells: impl Iterator<Item = &'a Cell>, mine: DateOrder) -> DateOrder {
    let (mut dm, mut md) = (0usize, 0usize);
    for cell in cells {
        if let Held::Text(s) = &cell.held {
            match text_date(s).and_then(|d| d.evidence()) {
                Some(DateOrder::DayMonth) => dm += 1,
                Some(DateOrder::MonthDay) => md += 1,
                _ => {}
            }
        }
    }
    match dm.cmp(&md) {
        std::cmp::Ordering::Greater => DateOrder::DayMonth,
        std::cmp::Ordering::Less => DateOrder::MonthDay,
        std::cmp::Ordering::Equal if dm > 0 => mine,
        std::cmp::Ordering::Equal => mine,
    }
}

/// Whether a column's dates are written as text (no date cells).
#[must_use]
pub fn is_text_date(cell: &Cell) -> bool {
    matches!(&cell.held, Held::Text(s) if text_date(s).is_some())
}
