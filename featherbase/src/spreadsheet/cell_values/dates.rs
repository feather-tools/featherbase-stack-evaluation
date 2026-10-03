//! Date and Date & time: the date and time the cell holds, to the
//! millisecond (Excel's float noise rounded away). The cell's format sets only
//! how the value is shown. A date and time with no zone is read in the
//! importing person's time zone. A time fits a Date column only at midnight.

use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime, NaiveTime, Offset, TimeZone, Utc};
use chrono_tz::Tz;

use super::{ColumnSpec, ColumnType, Reading, ReadingChoices, Reason, Value};
use crate::spreadsheet::{
    formats::FormatKind,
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

#[must_use]
pub fn read(cell: &Cell, column: &ColumnSpec, how: &ReadingChoices) -> Reading {
    let Some(local) = local_in(cell) else {
        return Reading::DoesNotFit(Reason::NotDate);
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

/// Suggesting Date: a date cell.
#[must_use]
pub fn looks_like_date(cell: &Cell) -> bool {
    local_in(cell).is_some()
}

/// Suggesting Date & time: a date cell with a time, held or shown.
#[must_use]
pub fn looks_like_date_time(cell: &Cell) -> bool {
    let shows_time = matches!(cell.format.kind, FormatKind::Date { time: Some(_), .. });
    local_in(cell).is_some_and(|l| shows_time || l.time() != NaiveTime::MIN)
}
