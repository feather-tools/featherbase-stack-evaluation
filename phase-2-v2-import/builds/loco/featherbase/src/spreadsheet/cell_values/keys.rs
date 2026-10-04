//! Key and unique values are compared ignoring letter case and all spaces.
//! This is the one normalisation: the database's unique index is on a hidden
//! `k_<id>` column holding exactly this, so Rust and SQL can't disagree.

/// The whitespace class removed from keys, spelled out so it doesn't depend
/// on a regex engine's or a collation's idea of a space.
pub const KEY_SPACES: &[char] = &[
    ' ', '\t', '\n', '\r', '\u{0B}', '\u{0C}', '\u{A0}', '\u{1680}', '\u{2000}', '\u{2001}',
    '\u{2002}', '\u{2003}', '\u{2004}', '\u{2005}', '\u{2006}', '\u{2007}', '\u{2008}', '\u{2009}',
    '\u{200A}', '\u{200B}', '\u{2028}', '\u{2029}', '\u{202F}', '\u{205F}', '\u{3000}', '\u{FEFF}',
];

/// Lower case (Unicode, collation-free) with every key space removed.
#[must_use]
pub fn normalise_key(text: &str) -> String {
    text.chars()
        .filter(|c| !KEY_SPACES.contains(c))
        .flat_map(char::to_lowercase)
        .collect()
}
