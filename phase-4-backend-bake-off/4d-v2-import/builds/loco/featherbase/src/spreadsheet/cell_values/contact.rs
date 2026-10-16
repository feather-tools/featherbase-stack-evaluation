//! Email, URL and Phone: the cell's text. A web address missing https://
//! gets it; a phone number is written in international form, using the
//! importing person's country when it has none. Both are counted on the
//! review and can be kept as written.

use phonenumber::{country, Mode};
use validator::ValidateEmail;

use super::{Reading, ReadingChoices, Reason, Tidy, Value};
use crate::spreadsheet::workbook::{Cell, Held};

fn text_of(cell: &Cell) -> String {
    match &cell.held {
        // A phone held as a number cell reads as its digits.
        Held::Number(n) if n.fract() == 0.0 && n.abs() < 1e16 => format!("{n:.0}"),
        _ => cell.shown(),
    }
}

/// Email: a well-formed address.
#[must_use]
pub fn read_email(cell: &Cell) -> Reading {
    let t = text_of(cell).trim().to_string();
    if t.validate_email() {
        Reading::fits(Value::Text(t))
    } else {
        Reading::DoesNotFit(Reason::NotEmail)
    }
}

#[must_use]
pub fn looks_like_email(cell: &Cell) -> bool {
    matches!(cell.held, Held::Text(_)) && text_of(cell).trim().validate_email()
}

fn host_like(s: &str) -> bool {
    let rest = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))
        .unwrap_or(s);
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    !s.contains(char::is_whitespace)
        && !s.contains('@')
        && host.contains('.')
        && host.split('.').all(|label| {
            !label.is_empty()
                && label
                    .chars()
                    .all(|c| c.is_alphanumeric() || c == '-' || c == ':')
        })
        && host
            .rsplit('.')
            .next()
            .is_some_and(|tld| tld.chars().all(char::is_alphabetic))
}

/// URL: stored as is; a missing https:// is added unless kept as written.
#[must_use]
pub fn read_url(cell: &Cell, how: &ReadingChoices) -> Reading {
    let t = text_of(cell).trim().to_string();
    if !host_like(&t) {
        return Reading::DoesNotFit(Reason::NotUrl);
    }
    if how.keep_as_written || t.starts_with("https://") || t.starts_with("http://") {
        return Reading::fits(Value::Text(t));
    }
    Reading::Fits {
        value: Value::Text(format!("https://{t}")),
        tidy: Some(Tidy::HttpsAdded),
    }
}

#[must_use]
pub fn looks_like_url(cell: &Cell) -> bool {
    matches!(cell.held, Held::Text(_)) && host_like(cell.shown().trim())
}

fn digits(s: &str) -> usize {
    s.chars().filter(char::is_ascii_digit).count()
}

/// Suggesting Phone: 7 to 15 digits with a +, space, dash or bracket, or 10
/// to 15 digits alone; never digits-only with a leading zero.
#[must_use]
pub fn looks_like_phone(cell: &Cell) -> bool {
    let t = text_of(cell);
    let t = t.trim();
    let only_digits = !t.is_empty() && t.chars().all(|c| c.is_ascii_digit());
    if only_digits {
        return (10..=15).contains(&t.len()) && !t.starts_with('0');
    }
    let allowed = t
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '+' | ' ' | '-' | '(' | ')' | '.'));
    allowed && (7..=15).contains(&digits(t)) && t.chars().any(|c| !c.is_ascii_digit())
}

/// The international dialling code of a country ("IN" → 91).
#[must_use]
pub fn dialling_code(country: &str) -> Option<u16> {
    phonenumber::metadata::DATABASE
        .by_id(country.to_ascii_uppercase().as_str())
        .map(phonenumber::Metadata::country_code)
}

/// A country's name for notes ("India").
#[must_use]
pub fn country_name(country: &str) -> String {
    match country.to_ascii_uppercase().as_str() {
        "IN" => "India".into(),
        "LK" => "Sri Lanka".into(),
        "US" => "the United States".into(),
        "GB" => "the United Kingdom".into(),
        "AE" => "the United Arab Emirates".into(),
        "SG" => "Singapore".into(),
        other => other.to_string(),
    }
}

/// Phone: tidied into one international layout, unless kept as written.
#[must_use]
pub fn read_phone(cell: &Cell, how: &ReadingChoices) -> Reading {
    let written = text_of(cell).trim().to_string();
    let allowed = written
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '+' | ' ' | '-' | '(' | ')' | '.'));
    if !allowed || !(7..=15).contains(&digits(&written)) {
        return Reading::DoesNotFit(Reason::NotPhone);
    }
    if how.keep_as_written || written.starts_with('+') {
        return Reading::fits(Value::Text(written));
    }
    let tidy = |v: String| Reading::Fits {
        tidy: (v != written).then_some(Tidy::PhoneTidied),
        value: Value::Text(v),
    };
    let id = how.country.to_ascii_uppercase().parse::<country::Id>().ok();
    if let Ok(number) = phonenumber::parse(id, &written) {
        if phonenumber::is_valid(&number) {
            return tidy(number.format().mode(Mode::International).to_string());
        }
    }
    // Not valid for the country: "+<code> " and the digits as grouped in the
    // file, one leading 0 dropped, separators as single spaces.
    let Some(code) = dialling_code(&how.country) else {
        return Reading::DoesNotFit(Reason::NotPhone);
    };
    let spaced: String = written
        .chars()
        .map(|c| {
            if matches!(c, '-' | '.' | '(' | ')') {
                ' '
            } else {
                c
            }
        })
        .collect();
    let mut groups: Vec<String> = spaced.split_whitespace().map(ToString::to_string).collect();
    if let Some(first) = groups.first_mut() {
        if let Some(rest) = first.strip_prefix('0') {
            *first = rest.to_string();
        }
    }
    groups.retain(|g| !g.is_empty());
    tidy(format!("+{code} {}", groups.join(" ")))
}
