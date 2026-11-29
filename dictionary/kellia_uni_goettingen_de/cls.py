"""KELLIA HTML class names."""

# TODO: (#0) Merge the classes that play the same role as Crum's into shared
# classes in `dictionary/cls.py`:
# - `FORMS` and Crum's `PRETTY` both wrap the forms of a word. They share the
#   box, but `.pretty` also enlarges its text, which would then apply to
#   KELLIA, unless it moves to a Crum-only selector (such as `#pretty`).
# - `MEANING` and Crum's `ROOT_TYPE_MEANING` are both the meaning box. The
#   shared class needs a neutral name, since KELLIA's box has no root or type,
#   and `.root-type-meaning .meaning` must become `> .meaning`, or it will hit
#   KELLIA's `td.meaning` cells. Renaming Crum's class requires regenerating
#   its pages.
# - `SUPER_ENTRY` and Crum's `SISTERS` both list the related entries, and both
#   are kept out of the index. But KELLIA boxes the list, while Crum boxes each
#   of its tables, so merging them requires unifying the layout first.

BIBL: str = "bibl"
# CITATION is a citation in the bibliography of a sense.
CITATION: str = "citation"
# DEFINITION is a definition of a sense, as opposed to a translation.
DEFINITION: str = "definition"
# DELIMITER separates the citations in the bibliography of a sense.
DELIMITER: str = "delimiter"
# ETYM holds the etymology of a word, on its card.
ETYM: str = "etym"
# ETYM_NOTE is a note in an etymology, or the note of an entry, which is
# rendered along with the etymology because it's mostly etymological (see
# `kellia.Etymology`).
ETYM_NOTE: str = "etym-note"
# EXAMPLE is a compound or a set phrase that illustrates a sense.
EXAMPLE: str = "example"
# FORMS holds the forms of a word, on its card. Crum embeds the forms of Greek
# words in its pages without it, so it's what styles them as a box.
FORMS: str = "kellia-forms"
# GREEK_REF cites the lexicons that list the Greek lemma of a loanword.
GREEK_REF: str = "greek-ref"
LANG: str = "lang"
# LEMMA is a word form that bears the spelling of the lemma of its entry.
LEMMA: str = "lemma"
# MEANING holds the senses of a word, on its card. Like `FORMS`, it's what
# styles them as a box.
MEANING: str = "kellia-meaning"
# NOTE is a note of a sense, or of its translation. It's prefixed, because
# `note` is the class of the body of a Crum page.
NOTE: str = "kellia-note"
ORTHS: str = "orths"
# REF lists the Greek equivalents of an Egyptian sense.
REF: str = "ref"
# SENSES is prefixed, because Crum uses `senses` for something else.
SENSES: str = "kellia-senses"
# SUPER_ENTRY holds the sisters of a word in its super entry.
SUPER_ENTRY: str = "super-entry"
# SUPER_ENTRY_TARGET is a sister in a super entry. The frontend links it to
# Coptic Dictionary Online, using the ID in its `data-key` attribute.
SUPER_ENTRY_TARGET: str = "super-entry-target"
# SUPPLEMENT holds the lines that follow the explanation and the bibliography of
# a sense: its examples, Greek equivalents, cross-references, and notes.
SUPPLEMENT: str = "supplement"
XR: str = "xr"
# XR_TARGET is the word that a cross-reference refers to. The frontend links
# it to Coptic Dictionary Online.
XR_TARGET: str = "xr-target"
