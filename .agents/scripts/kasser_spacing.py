#!/usr/bin/env python3
"""Set the Kasser transcriptions in Kasser's own spacing, once and for all.

Run from the repo root:

    python3 .agents/scripts/kasser_spacing.py [--write]

It applies the high-confidence rules of the spacing standard in
`.agents/commands/burt.md` to the `Entry` column of both books. What needs a
look at the scan is left to Burt. By default, it reads the local snapshots,
and prints the changes. With `--write`, it reads the live sheets, and fixes
them, through the service account's local key file.

It changes ordinary spaces, and nothing else: every new cell is checked before
any is written. Running it again changes nothing.
"""

# TODO: (#808) Delete this file when the Kasser reviews are complete.
# It's AI-generated, and not intended to stay in the repo in the long term.

import argparse
import re
import unicodedata
from collections import abc

import gspread

from dictionary.marcion_sourceforge_net import kasser
from utils import ensure, file, gcp, paths

# What the script can't touch: a Crum page, whose space is part of it, a
# script span, brackets of the book that adjoin one, and raised or lowered
# text, such as the number in `M~8`.
_FIXED_RE: re.Pattern[str] = re.compile(
    r"\\\d+[ab] |(?:\[ )?\[\[.*?\]\](?!\])(?: \])?|\S?[~^]\d+",
)

# The books of the Bible that Kasser cites by an abbreviation with a period.
_BIBLE = (
    "Ac|Apc|Co|Col|Ct|Dt|Eccl|Eph|Es|Ex|Gl|Gn|Hb|Jc|Jd|Jn|Js|Lc|Lm|Lv|Ma|"
    "Mc|Mt|Nb|Php|Pi|Pv|Ro|Th|Tim"
)
# A siglum's span.
_SIGLUM = r"\[\[\*?[A-Z][^\[\]]*\]\]"

# Each rule is a pattern, and what replaces it.
_RULES: list[tuple[str, str]] = [
    # A thin space, which we don't write: `(ici ?)`. A lacuna's question mark
    # may stand apart.
    (r"(?<=[^\s.]) (?=[?!])|(?<=[^\s.]\.) (?=[?!])", ""),
    # Stray spaces.
    (r"(?<=\() (?=BG)|(?<=») (?=,)", ""),
    # A colon in a reference: `HornerS: Mt.`, `ManiK: 14,30`, `PM 573: I Jn.`.
    (r"(?<=[A-Za-z0-9]:) (?=(?:I{1,3} |IV )?[A-Z][a-z.]|\d)", ""),
    (r"(?<=Mani[HKP]:) (?=P\b)", ""),
    # A colon in prose: `(ou: cendre?)`.
    (r"(?<=[a-zà-ÿ»”)]): (?=[a-zà-ÿ«])", " : "),
    (r"(?<=\]\]): (?=[a-zà-ÿ«]|\[\[)", " : "),
    (r"(?<=p\. 108): (?=\[\[)", " : "),
    # An abbreviated title or book, before a number: `Mt. 5,36`, `Mus. 59`.
    # Lowercase abbreviations keep their space: `p. 145`.
    (r"(?<![\w.])((?:\w+\.)*[A-Z]\w*\.) (?=\d)", r"\1"),
    # Within an abbreviation.
    (r"(?<=\bLant\.) (?=Q\.)|(?<=\bC\.Ham\.) (?=H\b)", ""),
    (r"(?<=\bS\.Hel\.) (?=St\.)|(?<=\bSt\.) (?=Crum\b)", ""),
    (r"(?<=\bBöh\.) (?=Pv\.)", ""),
    # A comma between chapter and verse, or volume and page: `Mus. 51, 77`.
    (rf"(\b(?:Mus\.|Aeg\.|AO |Mani[HKP]:|(?:{_BIBLE})\.)\d+,) (?=\d)", r"\1"),
    # Numbers of Till's texts, which Kasser sets tight.
    (r"(\bTill (?:Os|Urk)\.\d+(?:,\d+)*,) (?=\d)", r"\1"),
    # Numbers of Kahle's, which he sets apart: `Bal.71,72`.
    (r"(\bBal\.\d+(?:, \d+)*),(?=\d)", r"\1, "),
    # Consecutive sigla, and a siglum before a parenthesis.
    (rf"({_SIGLUM})(?={_SIGLUM}|\()", r"\1 "),
    (r"(\bM~\d+)(?=M~\d)", r"\1 "),
    # Missing spaces.
    (r"(?<=\]\])(?=«)|(?<=\bpl\.)(?=\[\[)", " "),
]


def _check(old: str, new: str) -> None:
    """Check that a cell changed only in its spaces, and that no text broke.

    Args:
        old: The cell.
        new: The same cell, with its spacing fixed.
    """

    def gaps(cell: str) -> abc.Generator[tuple[str, str, bool]]:
        # Each character, the next, and whether a space parts them.
        for m in re.finditer(r"(?=(\S)( *)(\S))", cell):
            yield m[1], m[3], bool(m[2])

    ensure.ensure(
        old.replace(" ", "") == new.replace(" ", ""),
        "More than spaces changed:",
        new,
    )
    ensure.ensure(
        new == new.strip() and "  " not in new,
        "Double, leading or trailing space:",
        new,
    )
    ensure.ensure(
        _FIXED_RE.findall(old) == _FIXED_RE.findall(new),
        "A space changed inside a span or the notation:",
        new,
    )
    for (a, b, was), (_, _, now) in zip(gaps(old), gaps(new), strict=True):
        ensure.ensure(
            was == now
            or not {unicodedata.category(c)[0] for c in (a, b)} <= set("LMN")
            # `M~2M~4`.
            or (now and a.isdigit() and b == "M"),
            "A word or a number split, or two joined, at",
            a + b,
            "in",
            new,
        )


def _apply(pattern: str, repl: str, cell: str) -> str:
    # Apply a rule everywhere but inside a span.
    spans = [m.span() for m in re.finditer(r"\[\[.*?\]\](?!\])", cell)]

    def replace(m: re.Match[str]) -> str:
        if any(start < m.start() < end - 1 for start, end in spans):
            return m[0]
        return m.expand(repl)

    return re.sub(pattern, replace, cell)


def respace(cell: str) -> str:
    """Set a cell in Kasser's spacing.

    Args:
        cell: The text of an entry.

    Returns:
        The same text, with its spaces fixed.
    """
    new = cell
    for pattern, repl in _RULES:
        # A match can hide the next one, as in a run of sigla.
        while (replaced := _apply(pattern, repl, new)) != new:
            new = replaced
    _check(cell, new)
    return new


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__.split("\n", maxsplit=1)[0],
    )
    parser.add_argument(
        "--write",
        action="store_true",
        help="Fix the live sheets.",
    )
    args = parser.parse_args()

    for book in kasser.Book:
        if not args.write:
            cells = list(file.read_tsv(kasser.TSV[book])[kasser.Col.ENTRY])
        else:
            worksheet = gcp.spreadsheet(
                paths.KASSER_SHEET_URL,
            ).get_worksheet_by_id(kasser.GID[book])
            col = gcp.column_nums(worksheet)[kasser.Col.ENTRY]
            cells = [str(v or "") for v in worksheet.col_values(col)[1:]]
        # Row 1 is the header.
        fixed = {
            row: (cell, respace(cell))
            for row, cell in enumerate(cells, 2)
            if cell != respace(cell)
        }
        if args.write and fixed:
            _ = worksheet.batch_update(
                [
                    {
                        "range": gspread.utils.rowcol_to_a1(row, col),
                        "values": [[new]],
                    }
                    for row, (_, new) in fixed.items()
                ],
                value_input_option=gspread.utils.ValueInputOption.raw,
            )
        for row, (old, new) in fixed.items():
            print(f"{book} {row}\n- {old}\n+ {new}")
        print(f"{book}: {len(fixed)} cells", "fixed" if args.write else "")


if __name__ == "__main__":
    main()
