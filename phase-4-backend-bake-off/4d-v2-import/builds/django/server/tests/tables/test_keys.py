import pytest

from tables.keys import display_key, normalise_key

# The whitespace the key rule ignores, spelt out here independently of the
# implementation (design §2.2), so removing one there fails here.
SPACES = [
    " ", "\u0009", "\u000a", "\u000d", "\u000b", "\u000c",  # ASCII space, tab, LF, CR, VT, FF
    " ",  # no-break space
    " ",  # Ogham space mark
    " ", " ", " ", " ", " ", " ", " ", " ", " ", " ",
    " ", "​",  # en quad … hair space, zero-width space
    " ", " ",  # line and paragraph separators
    " ",  # narrow no-break space
    " ",  # medium mathematical space
    "　",  # ideographic space
    "﻿",  # zero-width no-break space (BOM)
]

# Pairs the rule calls equal, and pairs it calls different.
SAME_LETTERS = [("STRASSE", "straße"), ("ΣΑΣ", "σας"), ("İstanbul", "i̇stanbul"), ("P101", "p101")]
DIFFERENT = [("P-101", "P101"), ("İ", "i"), ("Acme", "Acne")]


@pytest.mark.technical("the key rule ignores letter case and every listed whitespace character")
@pytest.mark.parametrize("space", SPACES, ids=[f"U+{ord(s):04X}" for s in SPACES])
def test_normalise_key_ignores_each_space(space):
    assert normalise_key(f"A{space}b{space}") == normalise_key("ab") == "ab"


@pytest.mark.technical("the key rule compares letters by Unicode case folding (ß, final sigma, dotted İ)")
def test_normalise_key_letter_case():
    for a, b in SAME_LETTERS:
        assert normalise_key(a) == normalise_key(b), (a, b)
    for a, b in DIFFERENT:
        assert normalise_key(a) != normalise_key(b), (a, b)


@pytest.mark.technical("the unique index agrees with the key rule: it refuses what the rule calls equal, keeps what it calls different")
@pytest.mark.django_db
def test_the_unique_index_agrees_with_the_key_rule():
    from django.db import transaction

    from tables import schema
    from tests import factories

    siraj = factories.user("siraj")
    module = factories.module("Purchasing")

    def create(name):
        with transaction.atomic():
            schema.create_table(module, name, [schema.NewColumn("Name", "text")], siraj)

    create("Ab")
    for space in SPACES:
        with pytest.raises(schema.TableNameTaken):
            create(f"A{space}b")
    for a, b in SAME_LETTERS:
        create(a)
        with pytest.raises(schema.TableNameTaken):
            create(b)
    for a, b in DIFFERENT:
        create(f"x{a}")
        create(f"x{b}")


@pytest.mark.technical("the display rule ignores letter case and spaces around, not inside")
def test_display_key():
    assert display_key("  Acme Traders ") == display_key("acme traders")
    assert display_key("Acme Traders") != display_key("AcmeTraders")
