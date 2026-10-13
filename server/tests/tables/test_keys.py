import pytest

from tables.keys import WHITESPACE, display_key, normalise_key


@pytest.mark.technical("the key rule ignores letter case and every listed whitespace character")
def test_normalise_key():
    assert normalise_key("p 101 ") == normalise_key("P101")
    assert normalise_key("P-101") != normalise_key("P101")
    for ch in WHITESPACE:
        assert normalise_key(f"A{ch}b") == "ab", repr(ch)
    assert normalise_key("STRASSE") == normalise_key("straße")
    assert normalise_key("ΣΑΣ") == normalise_key("σας")


@pytest.mark.technical("the display rule ignores letter case and spaces around, not inside")
def test_display_key():
    assert display_key("  Acme Traders ") == display_key("acme traders")
    assert display_key("Acme Traders") != display_key("AcmeTraders")
