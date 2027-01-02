"""Process our transcription of Kasser's Compléments and Morphologiques.

Kasser published two supplements to Crum's dictionary:
- Compléments au dictionnaire copte de Crum (IFAO, 1964).
- Compléments morphologiques au dictionnaire de Crum (BIFAO 64, 1966).
"""

import enum
import functools
import itertools
import pathlib
import typing
from collections import abc

import regex

from dictionary import cls as dict_cls
from dictionary.marcion_sourceforge_net import (
    cls,
    constants,
    ids,
    randy,
    wiki,
)
from utils import ensure, file, log, page, paths

# RAW_RE should match a raw entry.
# All non-Latin text is expected to be surrounded by double square brackets.
# Outside of double square brackets, there should remain only Latin text, drawn
# from the alphabet below. RAW_RE can be used to verify this structure.
RAW_RE: regex.Pattern[str] = regex.compile(
    "|".join(
        (
            r"\[\[.*?\]\]",
            # The backslash is only used in our notation, but should be absent
            # from the output.
            # Braces delimit footnotes, and are likewise absent from the output.
            r"[\p{Latin}=^0-9 *⟨⟩!–'(),\-./:;?\[\]_~«»\\°&—+±“”{}]",
        ),
    ),
)

# The languages we recognize. Each name is spelled as it appears in the
# Unicode names of the characters belonging to the language, because
# `randy.Languages.identify` identifies a text by searching those names for it.
# Latin text inside brackets is a siglum, and is handled separately. See
# `replace_siglum`.
Language: typing.TypeAlias = typing.Literal[
    "GREEK",
    "COPTIC",
]

# A language's alphabet is the character-class atoms — single characters,
# ranges, and Unicode property classes — that its text may be built from. Text
# belongs to a language when every one of its characters is drawn from that
# language's alphabet.
#
# NOTE: We spell the alphabets out, rather than reaching for `\p{Script=...}`
# and `\p{M}`, so that the pipeline enforces a limited, reviewed inventory. A
# character that nobody has vetted fails validation instead of slipping in
# unnoticed, and `_ALPHABETS` doubles as the record of what our transcription
# actually employs.
#
# NOTE: Entry order is load-bearing for language determination. A text is
# assigned the first language that any of its characters belongs to.
# NOTE: An atom is inserted into a character class verbatim, so a literal `-`,
# `]` or `^` has to be written escaped. Order within a character class is
# meaningless.
_ALPHABETS: dict[Language, tuple[str, ...]] = {
    "GREEK": (
        "α-ω",  # The Greek letters, final sigma included,
        "Α-Ρ",  # and their capitals, split in two because U+03A2
        "Σ-Ω",  # is unassigned.
        "\u0300",  # Grave accent.
        "\u0301",  # Acute accent.
        "\u0308",  # Diaeresis.
        "\u0313",  # Comma above, the smooth breathing.
        "\u0314",  # Reversed comma above, the rough breathing.
        "\u0342",  # Perispomeni.
        "\u0345",  # Ypogegrammeni.
        " ",
        ".",  # A lacuna: ...θυμιῶσαι.
        "⟨",
        "⟩",
    ),
    "COPTIC": (
        # See The Unicode Standard, ch. 7, Supralineation:
        # https://unicode.org/versions/Unicode16.0.0/core-spec/chapter-7/#G16256
        "\u0304",  # Macron, the syllabic stroke: ⲕⲱⲗ̄ⲡ.
        "\u0305",  # Overline, for numerals: ⲓ̅ⲃ̅.
        "\ufe24",  # Macron left half, opening a nomen sacrum's stroke.
        "\ufe25",  # Macron right half, closing it.
        "\ufe26",  # Conjoining macron, continuing it: ⲏ︤ⲗ︦ⲉ︦ⲙ︦ⲁ︦ⲥ︥.
        "\u0308",  # Diaeresis, over ⲓ̈.
        "\u0323",  # Dot below, marking an uncertain letter: ⲗⲁⲕⲟ̣.ⲧ.
        # Modifier letter prime, the numeral sign: ⲅʹ. It is what NFC makes of
        # U+0374 Greek numeral sign.
        "ʹ",
        "ⲁ-ⲱ",  # The Coptic letters,
        "ϣ-ϯ",  # those of them borrowed from Demotic,
        "ⳉ",  # Akhmimic khei,
        "ⳃ",  # crossed shei, also Akhmimic: ⳃⲱⲡⲉ,
        # The kai symbol, which also encodes a letter of dialect P: the kapa
        # with a hook that stands for ϭ (Morphologiques, p. 20).
        "ⳤ",
        "ⲹ",  # The other letters of dialect P: kapa,
        "ⲻ",  # ni,
        "ⲳ",  # alef,
        "ⳋ",  # and hori.
        "ⳓ",  # Old Coptic hei.
        "⸗",  # Double oblique hyphen, marking a pronominal form,
        "†",  # and dagger, marking a qualitative one.
        " ",
        ".",
        "?",  # An uncertain lacuna: ⲛ[?].
        "/",  # An abbreviation: ⲉⲅⲣⲁⲫ/.
        "(",
        ")",
        # Angle brackets mark letters supplied by the editor: ⲛⲁ⟨ⲧ⟩ϩⲁⲡ.
        # NOTE: Kasser also writes `⟨sim.⟩`, which "indique qu'une partie du
        # mot a été omise (ou redoublée vraisemblablement par haplographie (ou
        # dittographie), suivant ou précédant un groupe de lettres similaires"
        # (Sigles et Abréviations). As it marks an omission or a repetition
        # within the word, it belongs to the word, and so does a hyphen that
        # follows it: `[[⟨sim.⟩ⲓⲛⲉ]]`, `[[ⲕⲧ⟨sim.⟩-]]`, `[[ⲧ⟨ⲛ sim.⟩]]`. It
        # may even stand for the whole word: `[[⟨sim.⟩]]`. `Entry` enforces
        # this, and `Languages` exempts the Latin `sim.` from validation.
        "⟨",
        "⟩",
        "\\-",
        "\\[",  # Square brackets mark a lacuna, or, in the Morphologiques,
        "\\]",  # the Crum lemma that an entry falls under.
    ),
}


# The Latin `sim.`, within the angle brackets of a Coptic word:
# `ⲧ⟨ⲛ sim.⟩`, `ⲟⲩⲱϣ⟨sim. ⲉϥ...⟩`. See the NOTE on `⟨sim.⟩` in `_ALPHABETS`.
_SIM_RE: regex.Pattern[str] = regex.compile(
    r"(?<=⟨[^⟨⟩]*)\bsim\.(?=[^⟨⟩]*⟩)",
)


class Languages(randy.Languages[Language]):
    """The languages that the bracketed text of a transcription may be in."""

    @typing.override
    def identify(self, text: str) -> Language | None:
        # A word that `⟨sim.⟩` stands for in its entirety has no letter to
        # identify it by. Only Coptic words have `⟨sim.⟩`.
        language: Language | None = super().identify(text)
        if language is None and _SIM_RE.search(text):
            return "COPTIC"
        return language

    @typing.override
    def normalize_for_validation(self, language: Language, text: str) -> str:
        text = super().normalize_for_validation(language, text)
        if language != "COPTIC":
            return text
        # An asterisk usually marks a Coptic form as a reconstruction, in which
        # case it opens the brackets. Kasser also prints it within a word or a
        # quotation: ⲥⲁⲙⲏ*ⲧ, ⲧⲉϣⲗⲓ*[...]. It is substituted later.
        text = text.replace("*", "")
        # `sim.` is Latin, and stays in the text unvalidated.
        return _SIM_RE.sub("", text)


_LANGUAGES: Languages = Languages(
    typing.get_args(Language),
    _ALPHABETS,
    {
        "GREEK": dict_cls.GREEK,
        "COPTIC": cls.COPTIC,
    },
)


def replace_bracketed(match: regex.Match[str]) -> str:
    return _LANGUAGES.span(match.group(1))


# A siglum consists of an optional asterisk, a base, then any sequence of
# superscripts (`^`) and subscripts (`~`), each of which runs up to the next
# marker or the end of the siglum.
# A² is a base of its own. Kasser prints its 2 as a superscript, and so do we.
_SIGLUM_RE: regex.Pattern[str] = regex.compile(
    r"(\*)?(A\^2|\p{Latin})((?:[\^~][^\^~]+)*)",
)
_SIGLUM_MARK_RE: regex.Pattern[str] = regex.compile(r"([\^~])([^\^~]+)")

_BASES: list[str] = [
    "S",  # Sahidic
    "A",  # Akhmimic
    "A^2",  # Lycopolitan (Subakhmimic)
    "B",  # Bohairic
    "F",  # Fayyumic
    "M",  # Middle Egyptian (Kahle's)
    "P",  # The dialect of P. Bodmer VI (Proverbs)
    "H",  # Hermopolitan (Kasser's "achmouninique")
    "G",  # Kasser's G, closest to Bohairic
    "O",  # Old Coptic
]

# A superscript names the dialects that influence the base: S^a is Sahidic with
# Akhmimic traces.
_INFLUENCES: list[str] = [base.replace("^", "").lower() for base in _BASES] + [
    "x",  # An undetermined dialect. It only occurs as a superscript.
]

# What may precede the influences in a superscript.
_INFLUENCE_MARKS: list[str] = [
    "",
    # The mixture is artificial: S^:a is the work of an Akhmimic scribe who
    # knows Sahidic poorly, rather than of an intermediate dialect.
    ":",
    # Kasser explains the asterisk before a siglum, but not within one.
    "*",
]

# One influence, or two distinct ones: S^a, S^:f, H^xm.
_SUPERSCRIPTS: set[str] = {
    mark + "".join(influences)
    for mark in _INFLUENCE_MARKS
    for count in (1, 2)
    for influences in itertools.permutations(_INFLUENCES, count)
}

# Reservations about a form, which Kasser parenthesizes.
_RESERVATIONS: list[str] = [
    "(h)",  # Hapax: attested only once, so possibly a slip.
    "(h ?)",
    "(qq)",  # Quelques cas: a minority form, in up to a third of the cases.
    # Vulgar, in a manuscript that suggests otherwise: S~o(vl) is a strikingly
    # aberrant form in an old manuscript, whose forms are presumed old.
    "(vl)",
    "(vl ?)",
]

_SUBSCRIPTS: list[str] = [
    "o",  # Old: only attested in manuscripts that predate the 6th century.
    "vl",  # Vulgaire: vulgar language, or a slip of the scribe's.
    "o·vl",  # Attested in both old manuscripts and late vulgar ones.
    "vl·o",
    *_RESERVATIONS,
    *(f"o{reservation}" for reservation in _RESERVATIONS),
    # The rest are irregular spellings of the above.
    "(?)vl",  # Occurs twice. Presumably the same as "(vl ?)".
    "vg",  # Occurs once, as a typo for "vl".
]

# Kasser also prints a subscript without a siglum, after a form or a
# reference, to qualify it: [[ⲁⲁ]][[~(h)]], (ManiP[[~(qq)]]), (C 206,46
# [[~vl?]]). We treat it as a siglum of its own, made of nothing but the
# subscript. It takes no asterisk or superscript, and it draws from a narrower
# inventory than the subscripts of a full siglum.
_ORPHAN_SUBSCRIPTS: list[str] = [
    "(h)",
    "(qq)",
    "(vl ?)",
    "vl?",  # Occurs once. Presumably the same as "(vl ?)".
]
_CANONICAL: dict[str, str] = {"A^2": "L"}


def replace_siglum(match: regex.Match[str]) -> str:
    text: str = match.group(1)
    del match
    if text.startswith("~"):
        # This is an orphaned subscript.
        mark: str = text.removeprefix("~")
        ensure.ensure(
            mark in _ORPHAN_SUBSCRIPTS,
            "unknown orphan subscript:",
            repr(text),
        )
        return f'<span class="{dict_cls.DIALECT}"><sub>{mark}</sub></span>'
    siglum: regex.Match[str] | None = _SIGLUM_RE.fullmatch(text)
    ensure.ensure(siglum, "invalid siglum:", repr(text))
    assert siglum
    asterisk, base, marks = siglum.groups()
    ensure.ensure(base in _BASES, "unknown siglum base:", base, "in", text)
    html: list[str] = [page.ASTERISK if asterisk else ""]
    html.append(base.replace("^2", "<sup>2</sup>"))
    for marker, mark in _SIGLUM_MARK_RE.findall(marks):
        if marker == "^":
            ensure.ensure(
                mark in _SUPERSCRIPTS,
                "unknown superscript:",
                mark,
                "in",
                text,
            )
            html.append(f"<sup>{mark}</sup>")
            continue
        assert marker == "~"
        ensure.ensure(
            mark in _SUBSCRIPTS,
            "unknown subscript:",
            mark,
            "in",
            text,
        )
        html.append(f"<sub>{mark}</sub>")
    klass: str = _CANONICAL.get(base, base)
    return f'<span class="{dict_cls.DIALECT} {klass}">{"".join(html)}</span>'


_ITALIC_RE: regex.Pattern[str] = regex.compile(r"[\p{Latin} .',?]+")
# A gloss may contain italics, and Greek words in double square brackets, which
# are substituted (and validated) later: «... des deux cents [[κόλλαθον]]».
# Only Greek is allowed, because bracketed Coptic marks a quotation:
# «[[ϭⲁⲡⲉⲓ]] (?)».
# NOTE: A gloss can't contain single square brackets, with which Kasser
# supplies a word in a translation: «... mêlée à elle [l'eau froide]). This
# only occurs once, in a gloss that Kasser leaves open without an ellipsis,
# which we couldn't recognize anyway. See `replace_unclosed`.
_GLOSS_RE: regex.Pattern[str] = regex.compile(
    r"(?:[\p{Latin} ',\-.?!()_:;“”]|\[\[[\p{Greek}\p{M} .]+\]\])+",
)


def replace_italic(match: regex.Match[str]) -> str:
    italic: str = match.group(2)
    ensure.fullmatch(_ITALIC_RE, italic, "italic")
    return f"<i>{italic}</i>"


# NOTE: Guillemets enclose either a gloss or a quotation, such as the text of
# Crum's that a correction deletes or inserts.
# We tell them apart by their content: whatever matches `_GLOSS_RE` is a gloss.
# This is a heuristic that happens to be correct so far, although it's
# possible that cases in the remainder of the book will violate it. A gloss
# straying outside `_GLOSS_RE` would be taken for a quotation (which `_gloss`
# reports), but a quotation that fits it would pass for a gloss unnoticed.
# NOTE: We are forced to show some leniency in the treatment of guillemets, as
# they represent actual text that may contain typos, rather than our in-house
# notation.
_GUILLEMETS_SUB_RE: str = r"«((?:[^«»()]|\([^()]*\))*?)»"
# Kasser leaves a gloss open when it translates a quotation that breaks off, in
# which case it ends in an ellipsis. It runs no further than the parenthesis
# that encloses it, though it may stop short of it.
_UNCLOSED_SUB_RE: str = r"«((?:[^«»()]|\([^()]*\))*\.\.\.)?"
# The book contains unopened guillemets, so we permit them.
_UNOPENED_SUB_RE: str = r"»"


# The guillemets aren't part of the gloss, so they get a class of their own.
# They are written as character references, so that a stray guillemet trips the
# ban.
_OPEN_GUILLEMET: str = f'<span class="{cls.GUILLEMET}">&laquo;</span>'
_CLOSE_GUILLEMET: str = f'<span class="{cls.GUILLEMET}">&raquo;</span>'


def _gloss(match: regex.Match[str]) -> str:
    text: str = match.group(1)
    if _GLOSS_RE.fullmatch(text):
        return f'<span class="{dict_cls.GLOSS}">{text}</span>'
    # The guess may be wrong. See `_GUILLEMETS_SUB_RE`.
    log.warn(
        "guillemets taken for a quotation:",
        repr(text),
        "in",
        match.string,
    )
    return text


def replace_guillemets(match: regex.Match[str]) -> str:
    return _OPEN_GUILLEMET + _gloss(match) + _CLOSE_GUILLEMET


def replace_unclosed(match: regex.Match[str]) -> str:
    if match.group(1) is None:
        log.warn("unclosed guillemet without an ellipsis:", match.string)
        return _OPEN_GUILLEMET
    return _OPEN_GUILLEMET + _gloss(match)


def replace_unopened(match: regex.Match[str]) -> str:
    log.warn("unopened guillemet:", match.string)
    return _CLOSE_GUILLEMET


# A Crum page that Kasser prints in the margin: `\164b `. The space is part of
# the notation. A marker that lacks it isn't recognized, and trips the ban on
# backslashes.
_CRUM_PAGE_SUB_RE: str = r"\\(\d+[ab]) "


# A reference to a line of Crum's, with which Kasser opens an entry in place of
# a headword: `\145b l. 31, corriger «Jos 9 11» en «Jos 9 5».`.
_LINE_REFERENCE_RE: regex.Pattern[str] = regex.compile(
    rf"(?:{_CRUM_PAGE_SUB_RE})?l\. \d",
)


def replace_crum_page(match: regex.Match[str]) -> str:
    """Render the Crum page that Kasser prints in the margin.

    A page opens the line that it's printed beside. In the middle of an entry,
    that line is a new paragraph, so the marker doubles as a `\\n`. At the start
    of an entry, it leaves an empty paragraph behind, which `randy.Entry.html`
    drops.

    Args:
        match: The marker match. Its first group is the page and column.

    Returns:
        A paragraph break, with the page's HTML between the two paragraphs.
    """
    # Constructing the column validates it.
    column: wiki.Column = wiki.Column(match.group(1))
    # NOTE: The page precedes the paragraph, rather than opening it, or browsers
    # would take the page and the first word for a single word. A space wouldn't
    # separate them, because the page floats, so the space would collapse. It
    # would also be left leading the line in the search index, which extracts
    # the page, and would break the text fragments that link to it.
    html: str = f'<span class="{cls.CRUM_PAGE}">{column}</span>'
    return randy.CLOSE_PARAGRAPH + html + randy.OPEN_PARAGRAPH


_SUBSTITUTIONS: list[randy.Substitution] = [
    # Replace occurrences of ampersand with the HTML encoding.
    # NOTE: The ampersand substitution must precede the substitutions that
    # produce character references, which it would otherwise escape. As a
    # result, the others see an ampersand as escaped.
    randy.Substitution("&", "&amp;", ban=["&amp;amp"]),
    # NOTE: The guillemet substitutions must precede the italic one, so that
    # they see the italics within a gloss as typed. Closed guillemets must be
    # substituted before unclosed ones.
    randy.Substitution(_GUILLEMETS_SUB_RE, replace_guillemets, ban=["«", "»"]),
    randy.Substitution(_UNCLOSED_SUB_RE, replace_unclosed, ban=["«", "»"]),
    # NOTE: The stray guillemet substitution must follow the other guillemet
    # substitutions, so that it only sees the unpaired ones.
    randy.Substitution(_UNOPENED_SUB_RE, replace_unopened),
    # The transcription may italicize with a single underscore or a double one.
    # Whatever the distinction it intends, we render both alike.
    randy.Substitution(r"(__?)(.+?)\1", replace_italic, ban=["_"]),
    # A double-bracketed text that starts with a Latin letter (optionally
    # preceded by an asterisk) is a siglum, and so is one that starts with a
    # tilde, which is an orphan subscript. The siglum substitution must
    # precede the language one.
    randy.Substitution(
        randy.bracketed(r"(\*?\p{Latin}[^\[\]]*|~[^\[\]]*)"),
        replace_siglum,
        ban=["^"],
    ),
    # Kasser prints braces, which mark a letter to be deleted, in a single word
    # (Compléments, 32a). We reserve braces for footnotes, so we whitelist the
    # word, rather than admit braces to the alphabet. They are written as
    # character references, so that they don't pass for a footnote's.
    # NOTE: This substitution must precede the language one, which would reject
    # the braces.
    randy.Substitution(
        randy.bracketed("ⲙⲁϣ{ⲧ}ⲁ"),
        f'<span class="{cls.COPTIC}">ⲙⲁϣ&lbrace;ⲧ&rbrace;ⲁ</span>',
    ),
    randy.Substitution(
        randy.bracketed(r"(.*?)"),
        replace_bracketed,
        ban=["[[", "]]"],
    ),
    # An asterisk may also occur outside brackets, e.g. before a reference:
    # (*Jr Bal.146).
    # NOTE: The asterisk substitution must follow the siglum and language ones,
    # which expect to find the asterisk inside the brackets.
    randy.Substitution(r"\*", page.ASTERISK, ban=["*"]),
    # Outside double brackets, a subscript only occurs in the manuscript
    # numbers M₁ to M₁₀ and G₂ to G₄ (see Kasser's Sigles et Abréviations).
    # Kasser may subscript several G manuscripts at once: G₂.₃,₄.
    # NOTE: The subscript substitutions must follow the siglum one.
    randy.Substitution(r"M~([1-9]|10)(?!\d)", r"M<sub>\1</sub>", ban=["~"]),
    randy.Substitution(
        r"G~([2-4](?:[.,][2-4])*)(?![.,]?\d)",
        r"G<sub>\1</sub>",
        ban=["~"],
    ),
    # Outside double brackets, a superscript only occurs in a French ordinal
    # (1^er, 12^e mois), and in the shelfmark BN 129^1.
    # NOTE: The superscript substitutions must follow the siglum one.
    randy.Substitution(r"(?<=\d)\^(er|e)(?!\w)", r"<sup>\1</sup>", ban=["^"]),
    randy.Substitution(r"(?<=BN 129)\^1(?!\d)", r"<sup>1</sup>", ban=["^"]),
    # A double `\\n` is an unindented line break. Only the first line of a
    # block can hang, so the break opens a paragraph, styled to hang without a
    # gap. It must precede `PARAGRAPH`, which would consume its trailing `\n`.
    randy.Substitution(r"\\\\n", f'</p><p class="{cls.HANGING}">'),
    randy.Substitution(_CRUM_PAGE_SUB_RE, replace_crum_page),
    randy.PARAGRAPH,
    # NOTE: The footnote substitution must follow the one that escapes the
    # braces that Kasser prints.
    randy.footnote_substitution(),
]


class Col(enum.StrEnum):
    """Name of a column in the Kasser sheets that the snapshots track.

    The pipeline reads all of these but `NOTES`, which we track for the benefit
    of `diff` reviews. Both sheets share the same columns. The order is that of
    the sheets, and the snapshots retain it.
    """

    KASSER = "Kasser"
    MARCION = "Marcion"
    VIDE = "_v_"
    ENTRY = "Entry"
    NOTES = "Notes"


class Book(enum.StrEnum):
    """A book of Kasser's. The value is the HTML class of its element."""

    COMPLEMENTS = cls.COMPLEMENTS
    MORPHOLOGIQUES = cls.MORPHOLOGIQUES


# Each book has a sheet of its own, and therefore a snapshot of its own.
TSV: dict[Book, pathlib.Path] = {
    Book.COMPLEMENTS: paths.KASSER_COMPLEMENTS_TSV,
    Book.MORPHOLOGIQUES: paths.KASSER_MORPHOLOGIQUES_TSV,
}
ensure.equal_sets(Book, TSV.keys(), "Kasser snapshots")

# The gid of each book's sheet.
GID: dict[Book, int] = {
    Book.COMPLEMENTS: paths.KASSER_COMPLEMENTS_SHEET_GID,
    Book.MORPHOLOGIQUES: paths.KASSER_MORPHOLOGIQUES_SHEET_GID,
}
ensure.equal_sets(Book, GID.keys(), "Kasser sheets")

# Each book's entries are rendered under an element of its own.
ID: dict[Book, str] = {
    Book.COMPLEMENTS: ids.COMPLEMENTS,
    Book.MORPHOLOGIQUES: ids.MORPHOLOGIQUES,
}
ensure.equal_sets(Book, ID.keys(), "Kasser element ids")


class _ComplementsColumn(randy.Column):
    """A column of the Compléments.

    The addenda start below the columns of page 115, and end on page 116. They
    span the page. Most amend an entry, and are transcribed within it, but some
    are entries that Kasser adds between two others. Those have rows of their
    own, placed where he adds them, under the page of the addenda.
    """

    FIRST = 1
    LAST = 115
    UNDIVIDED = frozenset({"115", "116"})


class _MorphologiquesColumn(randy.Column):
    FIRST = 25
    LAST = 66


_BRACKETED_RE: regex.Pattern[str] = regex.compile(randy.bracketed(".*?"))

COLUMN: dict[Book, type[randy.Column]] = {
    Book.COMPLEMENTS: _ComplementsColumn,
    Book.MORPHOLOGIQUES: _MorphologiquesColumn,
}
ensure.equal_sets(Book, COLUMN.keys(), "Kasser columns")

# The number of pages that each book's alphabetical entries span. The
# Morphologiques closes with paradigms, which have no headwords.
NUM_PAGES: dict[Book, int] = {
    Book.COMPLEMENTS: 115,  # Pages 1 to 115.
    Book.MORPHOLOGIQUES: 37,  # Pages 25 to 61.
}
ensure.equal_sets(Book, NUM_PAGES.keys(), "Kasser page counts")


@typing.final
class Entry(randy.Entry[randy.Column]):
    """Entry represents an entry in the Kasser sheet."""

    def __init__(
        self,
        record: dict[typing.Hashable, typing.Any],
        book: Book,
        last_crum_page: wiki.Column | None,
    ) -> None:
        """Initialize and validate the entry.

        Kasser only prints a Crum page where it changes, so an entry without
        one falls under the last page printed before it. Our site shows an
        entry apart from its predecessors in the book, so we make every entry
        open with its page.

        Args:
            record: The entry's row in the sheet.
            book: The book that the entry belongs to.
            last_crum_page: The last Crum page marked before the entry, or None
                if there is none.
        """
        self.book: Book = book
        text: str = record[Col.ENTRY]
        # TODO: (#0) Many of the inherited pages are inaccurate, because Kasser
        # often omits a page where it does change. For example, he prints none
        # beside ϩⲏⲧ «nord», which inherits 717a, while Crum has it on 717b.
        # Nor does he print any in the addenda, so ⲥⲏⲛⲉ «grenier» inherits
        # 342b, while Crum has it on 343b. Consider correcting such pages,
        # which has to be done by hand, by adding them to the sheet.
        if last_crum_page and not regex.match(_CRUM_PAGE_SUB_RE, text):
            text = f"\\{last_crum_page} {text}"
        super().__init__(
            COLUMN[book](record[Col.KASSER]),
            text,
            record[Col.MARCION],
            record[Col.VIDE],
            RAW_RE,
        )

        ensure.ensure(
            regex.match(_CRUM_PAGE_SUB_RE, self.entry),
            self,
            "has no Crum page, and neither do the entries before it",
        )
        # The entries that follow may inherit the page, so a typo in it would
        # spread. Verifying the order catches some.
        for crum_page in map(
            wiki.Column,
            regex.findall(_CRUM_PAGE_SUB_RE, self.entry),
        ):
            ensure.ensure(
                last_crum_page is None or last_crum_page <= crum_page,
                self,
                "has Crum page",
                crum_page,
                "out of order, following",
                last_crum_page,
            )
            last_crum_page = crum_page
        assert last_crum_page
        # The page that the next entry falls under, unless it has its own.
        self.last_crum_page: wiki.Column = last_crum_page
        # See the NOTE on `⟨sim.⟩` in `_ALPHABETS`.
        ensure.ensure(
            "sim." not in _BRACKETED_RE.sub("", self.entry),
            self,
            "has a `sim.` outside double brackets",
        )
        if len(self.keys) > 1 and not self.vide:
            # Non-vide entries with multiple keys are extremely rare, and
            # generally belong to entries that are being investigated for
            # merging. See #634.
            log.warn(
                "Non-vide entry:",
                self.entry,
                "has multiple Marcion keys:",
                self.keys,
            )

    @typing.override
    def subs(self) -> abc.Generator[randy.Substitution]:
        yield from _SUBSTITUTIONS
        # Kasser's addenda span only two pages, without columns, so the page is
        # always inferred, and an addendum can't name one.
        yield self.addendum_substitution()

    @property
    @typing.override
    def addenda_page(self) -> str:
        # Only the Compléments has addenda. Those for pages up to 35 are on
        # page 115, and those for pages from 47 onward are on page 116. Pages
        # 36 to 46 have none.
        ensure.ensure(
            self.book == Book.COMPLEMENTS,
            self,
            "has an addendum, but the",
            self.book,
            "has no addenda",
        )
        ensure.ensure(
            self.page.ordered(),
            self,
            "is an addendum, so it can't have one",
        )
        num: int = self.page.num()
        if num <= 35:
            return "115"
        ensure.ensure(
            num >= 47,
            self,
            "has an addendum, but its page has no addenda",
        )
        return "116"

    @property
    @typing.override
    def headword(self) -> str:
        """The entry's raw headword.

        Returns:
            The first bracketed text in the entry, as transcribed.
        """
        ensure.ensure(not self.line_reference(), self, "has no headword")
        match: regex.Match[str] | None = _BRACKETED_RE.search(self.entry)
        ensure.ensure(match, self, "has no headword")
        assert match
        return match[0].removeprefix("[[").removesuffix("]]")

    def line_reference(self) -> bool:
        """Check whether the entry opens with a reference to a line of Crum's.

        Returns:
            Whether the entry has a line reference in place of a headword.
        """
        return bool(_LINE_REFERENCE_RE.match(self.entry))

    @typing.override
    def __str__(self) -> str:
        return f"{self.book} {self.page} {self.entry}"


@functools.cache
def entries(book: Book) -> list[Entry]:
    """Read the entries of a book's sheet snapshot.

    Args:
        book: The book whose snapshot to read.

    Returns:
        The entries, in the order of the sheet.
    """
    records: list[dict[typing.Hashable, typing.Any]] = file.read_tsv(
        TSV[book],
    ).to_dict(orient="records")
    result: list[Entry] = []
    last_crum_page: wiki.Column | None = None
    for r in records:
        result.append(Entry(r, book, last_crum_page))
        last_crum_page = result[-1].last_crum_page
    return result


@functools.cache
def by_marcion_key(book: Book) -> dict[str, list[Entry]]:
    return randy.by_marcion_key(entries(book))


def is_reserved(key: int) -> bool:
    """Check whether a Marcion key is reserved for a word that Kasser adds.

    Args:
        key: The Marcion key.

    Returns:
        Whether the key is in the reserved range.
    """
    return constants.KASSER_MIN_KEY <= key <= constants.KASSER_MAX_KEY


@functools.cache
def new_words() -> dict[int, str]:
    """Find the words that Kasser adds to Crum.

    Returns:
        A map from the key of each word to its headword, sorted by key.
    """
    words: dict[int, str] = {}
    keys: set[int] = set()
    for entry in itertools.chain.from_iterable(map(entries, Book)):
        for key in filter(is_reserved, entry.keys):
            keys.add(key)
            if not entry.vide:
                _ = words.setdefault(key, entry.headword)
    ensure.equal_sets(
        keys,
        words.keys(),
        "Kasser words consisting entirely of vide entries",
    )
    return dict(sorted(words.items()))


def root_html(key: str) -> abc.Generator[str]:
    """Render the Kasser entries of a Marcion root, or of a new word.

    Args:
        key: The Marcion key.

    Yields:
        An element for each book that has entries for the root, structured like
        the Wiki's.
    """
    for book in Book:
        yield from randy.quire(
            book,
            ID[book],
            cls.KASSER_PAGE,
            by_marcion_key(book).get(key, []),
        )
