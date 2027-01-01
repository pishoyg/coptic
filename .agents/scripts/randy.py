#!/usr/bin/env python3
"""Serve a transcription's review page, whose Accept buttons fix its sheet.

Run from the repo root:

    python3 .agents/scripts/randy.py OUT [--book BOOK] [--no-serve]

BOOK is `wiki` (Crum, the default, for Randy), or one of Kasser's books,
`complements` or `morphologiques` (for Burt).

OUT holds the line crops and `findings.json`, or several
`findings-*.json` from subagents, which it merges in book order under
`--title`. The script checks every finding against the snapshot of the
sheet, writes OUT/index.html, and serves OUT on 127.0.0.1. Each Accept
button writes its fix into the live sheet, through the service account's
local key file.

The findings file:

    {
      "title": "Crum 2a–2b",
      "clean": [23, 27],
      "rows": [
        {"row": 10, "findings": [
          {"crop": "2a-1-7", "certainty": "certain",
           "why": "Wide gap before `with ϯ`, at the end of the line.",
           "find": "[[ⲡⲁ. ⲛⲛⲓⲟⲩⲧⲁϩ]]; with",
           "replace": "[[ⲡⲁ. ⲛⲛⲓⲟⲩⲧⲁϩ]];\\twith"}
        ]}
      ]
    }

Rows are line numbers in the book's TSV snapshot, which are sheet rows.
A finding cites the crop of its line, or of the first where it spans a
line break. `certainty` is certain, suspected, or unverified. `why` is
plain text, with `code` in backticks. An unverified finding may omit
`replace`: its `find` is then the snippet in doubt. An optional `skipped`
maps the rows left out of the review to the reason, such as the ones that
Kasser's addenda add: `{"177": "addendum, page 115"}`.

The page shows each finding's lines between the lines above and below
them, dimmed. Every Find must occur exactly once in its cell. The
findings of a row are checked in order, each against the cell as the
ones before it left it.

A finding that fails a check doesn't stop the script. It's printed, and the
page shows what's wrong with it, such as a fix that seems already applied.
Its Accept button is grayed out if the fix can't apply to the cell.
"""

# TODO: (#503, #808) Delete this file when the reviews are complete.
# It's AI-generated, and not intended to stay in the repo in the long term.

import argparse
import dataclasses
import functools
import html
import http.server
import json
import re
import shutil
import sys
import unicodedata
import webbrowser
from pathlib import Path
from typing import Any

import gspread

from dictionary.marcion_sourceforge_net import kasser, wiki
from utils import gcp, paths

FONT = Path("docs/fonts/AntinoouFont-1.0.6/Antinoou.woff2")
LEXICON = f"{paths.URL}/crum/{{id}}.html"
CERTAINTIES = ("certain", "suspected", "unverified")
# A line's crop, such as `143b-1-9`: line 9 of strip 1. The crops' directory
# also holds whole strips, such as `143b-1`.
LINE_CROP = re.compile(r".+-\d+-\d+")


@dataclasses.dataclass(frozen=True)
class Book:
    """A transcription, its sheet, and the snapshot of it."""

    tsv: Path
    url: str
    gid: int
    # The columns, by name, in the snapshot's order.
    cols: tuple[str, ...]
    # The column that gives the printed page.
    page: str
    # Matches an entry's headword.
    headword: str
    marcion: str = "Marcion"
    entry: str = "Entry"

    def sheet_link(self, row: int) -> str:
        return (
            f"{self.url}/edit?gid={self.gid}#gid={self.gid}&range={row}:{row}"
        )


def kasser_book(book: kasser.Book) -> Book:
    return Book(
        tsv=kasser.TSV[book],
        url=paths.KASSER_SHEET_URL,
        gid=kasser.GID[book],
        cols=tuple(kasser.Col),
        page=kasser.Col.KASSER,
        # The headword is the first bracketed text, with Kasser's own brackets:
        # `[[[ⲁⲃⲱⲕ]]]`, `[[[ⲁ]ⲧϫⲉⲛ-]]`. A few entries have none: they only
        # correct a line of Crum's.
        headword=r"\[\[(.+?)\]\](?!\])",
    )


BOOKS = {
    "wiki": Book(
        tsv=paths.WIKI_TSV,
        url=paths.WIKI_SHEET_URL,
        gid=paths.WIKI_SHEET_GID,
        cols=tuple(wiki.Col),
        page=wiki.Col.CRUM,
        headword=r"\[\[\[(.+?)\]\]\]",
    ),
    "complements": kasser_book(kasser.Book.COMPLEMENTS),
    "morphologiques": kasser_book(kasser.Book.MORPHOLOGIQUES),
}


@dataclasses.dataclass(frozen=True)
class Fix:
    """A fix to a cell of the sheet."""

    row: int
    marcion: str
    find: str
    replace: str


def count(hay: str, needle: str) -> int:
    """Count occurrences of a snippet, overlapping ones included.

    Args:
        hay: The text to search.
        needle: The snippet to count.

    Returns:
        The number of occurrences.
    """
    n, i = 0, hay.find(needle)
    while i != -1:
        n, i = n + 1, hay.find(needle, i + 1)
    return n


def applied(cell: str, find: str, replace: str) -> bool:
    """Tell whether a cell seems to have a fix already.

    Args:
        cell: The cell.
        find: The fix's Find.
        replace: The fix's Replace.

    Returns:
        Whether the cell has the Replace, and no Find outside it.
    """
    return count(cell, replace) == 1 and count(cell, find) == count(
        replace,
        find,
    )


def letters(text: str) -> tuple[str, list[int]]:
    """Reduce a text to its letters and digits.

    Args:
        text: The text.

    Returns:
        The letters and digits, and the index of each in the text.
    """
    text = text.replace("\\t", "  ").replace("\\n", "  ")
    at = [i for i, c in enumerate(text) if c.isalnum()]
    return "".join(text[i] for i in at), at


def diagnose(cell: str, find: str) -> str:
    """Explain why a Find doesn't pick out one spot in a cell.

    Args:
        cell: The cell.
        find: The snippet, which doesn't occur exactly once.

    Returns:
        The explanation, with `code` in backticks.
    """
    if not find:
        return "The finding has no Find."
    n = count(cell, find)
    if n:
        return f"Find is ambiguous: it occurs {n} times in the cell."
    if unicodedata.normalize("NFC", find) in unicodedata.normalize(
        "NFC",
        cell,
    ):
        return "Find is in the cell, but with look-alike code points."
    (hay, at), (needle, _) = letters(cell), letters(find)
    if needle and count(hay, needle) == 1:
        i = hay.index(needle)
        # Reach to the letters around, to show what differs at the ends.
        start = at[i - 1] + 1 if i else 0
        while unicodedata.combining(cell[start]):
            start += 1
        end = [*at, len(cell)][i + len(needle)]
        now = cell[start:end].strip()
        return (
            "Find differs from the cell in spacing, punctuation, marks, or "
            f"markup. The cell has `{now}`."
        )
    words = re.findall(r"\w+", find.replace("\\t", " ").replace("\\n", " "))
    missing = [w for w in words if w not in cell]
    if missing:
        listed = ", ".join(f"`{w}`" for w in missing)
        return f"Find isn't in the cell, which lacks {listed}."
    return (
        "Find isn't in the cell, though all its words are: they may have been "
        "reordered or split up."
    )


@functools.cache
def worksheet(book: Book) -> gspread.worksheet.Worksheet:
    return gcp.spreadsheet(book.url).get_worksheet_by_id(book.gid)


def accept(book: Book, fix: Fix) -> str:
    """Write a fix into the live sheet.

    Args:
        book: The book whose sheet to fix.
        fix: The fix.

    Returns:
        What happened.

    Raises:
        ValueError: The fix doesn't apply to the live cell.
    """
    ws, row = worksheet(book), fix.row
    cols = gcp.column_nums(ws)
    values = ws.row_values(row) + [""] * len(cols)
    if values[cols[book.marcion] - 1] != fix.marcion:
        raise ValueError(f"Row {row} isn't Marcion {fix.marcion or "(none)"}.")
    cell = values[cols[book.entry] - 1]
    if applied(cell, fix.find, fix.replace):
        return f"Already applied to row {row}."
    if count(cell, fix.find) != 1:
        raise ValueError(f"Row {row}: {diagnose(cell, fix.find)}")
    new = cell.replace(fix.find, fix.replace, 1)
    gcp.write_cell(ws, row, cols[book.entry], new)
    return f"Applied to row {row}."


class Snapshot:
    """The snapshot, with the fixes applied so far."""

    def __init__(self, book: Book, tsv: Path) -> None:
        self.book = book
        text = tsv.read_text(encoding="utf-8")
        self.rows = [line.split("\t") for line in text.split("\n")]

    def get(self, row: int, col: str) -> str:
        return self.rows[row - 1][self.book.cols.index(col)]

    def cell(self, row: int) -> str:
        return self.get(row, self.book.entry)

    def headword(self, row: int) -> str:
        match = re.search(self.book.headword, self.cell(row))
        return match.group(1) if match else ""

    def fix(self, row: int, find: str, replace: str) -> None:
        entry = self.book.cols.index(self.book.entry)
        self.rows[row - 1][entry] = self.cell(row).replace(find, replace, 1)


def diff(find: str, replace: str) -> tuple[str, str]:
    """Render Find and Replace with their differing middles marked.

    Args:
        find: The snippet.
        replace: The corrected snippet.

    Returns:
        Find and Replace in HTML.
    """
    p = 0
    while p < min(len(find), len(replace)) and find[p] == replace[p]:
        p += 1
    s = 0
    while (
        s < min(len(find), len(replace)) - p
        and find[-1 - s] == replace[-1 - s]
    ):
        s += 1
    e = html.escape

    def mark(t: str, tag: str) -> str:
        mid = t[p : len(t) - s]
        return f"{e(t[:p])}<{tag}>{e(mid)}</{tag}>{e(t[len(t) - s :])}"

    return mark(find, "del"), mark(replace, "ins")


def snippet(label: str, shown: str) -> str:
    return f'<div class="snip"><b>{label}</b><code>{shown}</code></div>'


def prose(text: str) -> str:
    """Escape plain text, and set `backticked` runs as code.

    Args:
        text: The text.

    Returns:
        The text in HTML.
    """
    parts = html.escape(text).split("`")
    return "".join(
        f"<code>{p}</code>" if i % 2 else p for i, p in enumerate(parts)
    )


def neighbors(out: Path, crop: str) -> tuple[str, str]:
    """Name the crops of the lines above and below a line, if any.

    Args:
        out: The crops' directory.
        crop: The line's crop, such as `143b-1-9`: line 9 of strip 1.

    Returns:
        The crops above and below, each empty if there's none.
    """
    strip, line = crop.rsplit("-", 1)
    col, s = strip.rsplit("-", 1)
    above = [f"{strip}-{int(line) - 1}", f"{col}-{int(s) - 1}-10"]
    below = [f"{strip}-{int(line) + 1}", f"{col}-{int(s) + 1}-1"]

    def first(names: list[str]) -> str:
        return next((c for c in names if (out / f"{c}.png").is_file()), "")

    return first(above if int(line) > 1 else above[1:]), first(below)


def check(
    f: dict[str, Any],
    cell: str,
    after: int,
    out: Path,
) -> tuple[list[str], bool]:
    """Check a finding.

    Args:
        f: The finding.
        cell: Its cell, as the findings before it left it.
        after: The previous finding's index in the cell.
        out: The crops' directory.

    Returns:
        What's wrong with it, with `code` in backticks, and whether its fix
        can apply to the cell.
    """
    problems = []
    cert, crop = f.get("certainty"), f.get("crop")
    find, replace = str(f.get("find", "")), f.get("replace")
    if cert not in CERTAINTIES:
        problems.append(f"Unknown certainty `{cert}`.")
    if not LINE_CROP.fullmatch(str(crop)):
        problems.append(f"The crop `{crop}` isn't a line's.")
    elif not (out / f"{crop}.png").is_file():
        problems.append(f"The crop `{crop}.png` is missing.")
    if replace is None and cert != "unverified":
        problems.append("There is no Replace, so this needs a manual fix.")
    if replace == find:
        problems.append("Replace equals Find, so there is nothing to apply.")
    elif replace and find and applied(cell, find, replace):
        problems.append("The fix seems already applied.")
        return problems, False
    if not find or count(cell, find) != 1:
        problems.append(diagnose(cell, find))
        return problems, False
    if cell.index(find) < after:
        problems.append("Out of order: this comes before the finding above.")
    return problems, replace not in (None, find)


def render_finding(
    n: int,
    f: dict[str, Any],
    out: Path,
    problems: list[str],
    applies: bool,
) -> str:
    crop = str(f.get("crop"))
    cert = str(f.get("certainty"))
    find, replace = str(f.get("find", "")), f.get("replace")
    if replace is None:
        fix, button = snippet("In doubt", html.escape(find)), ""
    else:
        shown_find, shown_replace = diff(find, str(replace))
        fix = snippet("Find", shown_find) + snippet("Replace", shown_replace)
        button = (
            f'<button type="button" class="accept" data-n="{n}"'
            f'{"" if applies else " disabled"}>Accept</button>'
        )
    imgs = ""
    if (out / f"{crop}.png").is_file():
        above, below = (
            neighbors(out, crop) if LINE_CROP.fullmatch(crop) else ("", "")
        )
        imgs = "".join(
            f'<img src="{html.escape(c)}.png"'
            f' alt="Scan of line {html.escape(c)}"'
            f'{"" if c == crop else " class=ctx"} loading="lazy">'
            for c in [above, crop, below]
            if c
        )
        imgs = f'<figure class="scan">{imgs}</figure>'
    warnings = "".join(f'<p class="warn">⚠ {prose(p)}</p>' for p in problems)
    return (
        f'<li class="f {html.escape(cert)}{" problem" if problems else ""}"'
        f' id="f{n}">'
        f'<div class="fh"><span class="n">{n}</span>'
        f'<span class="tag">{html.escape(cert)}</span>'
        f'<span class="line">{html.escape(crop)}</span>'
        f"{button}</div>{warnings}"
        f'<p class="why">{prose(str(f.get("why", "")))}</p>'
        f"{imgs}{fix}"
        '<p class="msg" role="status"></p></li>'
    )


def build(
    spec: dict[str, Any],
    out: Path,
    snapshot: Snapshot,
) -> tuple[str, dict[int, Fix]]:
    flagged: list[int] = []
    sections, nav, fixes = [], [], {}
    totals = dict.fromkeys(CERTAINTIES, 0)
    n = 0
    for row_spec in spec["rows"]:
        row = int(row_spec["row"])
        marcion = snapshot.get(row, snapshot.book.marcion)
        col = snapshot.get(row, snapshot.book.page)
        hw = snapshot.headword(row)
        after, items = 0, []
        for f in row_spec["findings"]:
            n += 1
            cert = str(f.get("certainty"))
            totals[cert] = totals.get(cert, 0) + 1
            cell = snapshot.cell(row)
            problems, applies = check(f, cell, after, out)
            find = str(f.get("find", ""))
            if find and count(cell, find) == 1:
                after = cell.index(find)
            if applies:
                replace = str(f["replace"])
                snapshot.fix(row, find, replace)
                fixes[n] = Fix(row, marcion, find, replace)
            if problems:
                flagged.append(n)
                print(f"Row {row}, finding {n}: {" ".join(problems)}")
            items.append(render_finding(n, f, out, problems, applies))
        ids = marcion.split()
        links = [
            f'<a href="{url}" target="_blank" rel="noopener">{text}</a>'
            for url, text in [
                (snapshot.book.sheet_link(row), f"Sheet row {row}"),
                *((LEXICON.format(id=i), f"Marcion {i}") for i in ids),
            ]
        ]
        # An entry that isn't in Crum has no Marcion ID.
        nav.append(f'<a href="#r{row}">{html.escape(marcion or hw)}</a>')
        sections.append(
            f'<section id="r{row}"><h2><span class="mid">'
            f"{html.escape(marcion)}</span>"
            f'<span class="col">{html.escape(col)}</span>'
            f'<span class="hw">{html.escape(hw)}</span></h2>'
            f'<p class="links">{" · ".join(links)}</p>'
            f'<ol>{"".join(items)}</ol></section>',
        )

    def names(rows: list[int]) -> str:
        return ", ".join(
            f"{snapshot.get(r, snapshot.book.marcion)} <span class=hw>"
            f"{html.escape(snapshot.headword(r))}</span>"
            for r in rows
        )

    notes = []
    if flagged:
        links = [f'<a href="#f{i}">{i}</a>' for i in flagged]
        notes.append(f"<b>⚠ Check by hand</b> {", ".join(links)}.")
    if spec.get("repeated"):
        notes.append(
            f"<b>⚠ Reviewed more than once</b> {names(spec["repeated"])}.",
        )
    if spec.get("clean"):
        clean = names(spec["clean"])
        notes.append(f"<b>Clean</b> {clean}.")
    for r, why in spec.get("skipped", {}).items():
        notes.append(
            f"<b>Skipped</b> {names([int(r)])} ({html.escape(why)}).",
        )
    bars = "".join(
        f'<div class="bar {k}" style="flex-grow:{v}"><b>{v}</b> {k}</div>'
        for k, v in totals.items()
        if v
    )
    page = (
        PAGE.replace("$TITLE", html.escape(spec["title"]))
        .replace("$TOTAL", str(n))
        .replace("$BARS", bars)
        .replace("$NOTES", " ".join(notes))
        .replace("$NAV", "".join(nav))
        .replace("$SECTIONS", "".join(sections))
    )
    return page, fixes


def serve(book: Book, out: Path, fixes: dict[int, Fix]) -> None:
    """Serve the page, and apply the fixes it accepts.

    Args:
        book: The book whose sheet to fix.
        out: The page's directory.
        fixes: The fixes, by finding number.
    """

    class Handler(http.server.SimpleHTTPRequestHandler):
        """Serve the files in `out`, and accept fixes by POST."""

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(out), **kwargs)

        def log_message(  # dead: disable
            self,
            *args: Any,
        ) -> None:  # pylint: disable=W0221
            pass

        def do_POST(self) -> None:  # dead: disable  # pylint: disable=C0103
            # Refuse requests from other sites' pages.
            host = self.headers.get("Host", "")
            if host != f"127.0.0.1:{port}" or self.headers.get(
                "Origin",
            ) != (f"http://{host}"):
                self.send_error(403)
                return
            length = int(self.headers.get("Content-Length", 0))
            n = json.loads(self.rfile.read(length)).get("n")
            status = 200
            try:
                if n not in fixes:
                    raise ValueError(f"No finding {n} has a fix.")
                message = accept(book, fixes[n])
            except (ValueError, gspread.exceptions.APIError) as e:
                status, message = 409, str(e)
            print(f"Finding {n}: {message}", flush=True)
            body = json.dumps({"message": message}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    url = f"http://127.0.0.1:{port}/"
    print(f"Serving {url}", flush=True)
    webbrowser.open(url)
    server.serve_forever()


CSS = """
@font-face{font-family:Antinoou;src:url(fonts/Antinoou.woff2) format(woff2);
size-adjust:125%}
:root{color-scheme:light dark;--bg:light-dark(#fcfcfc,#1a1b1e);
--ink:light-dark(#333,#d8d8d8);--strong:light-dark(#2c3e50,#bccbdb);
--muted:light-dark(#6b6b6b,#9a9a9a);--line:light-dark(#e2e5e8,#33363b);
--card:light-dark(#fff,#232428);--code:light-dark(#f1f4f7,#2b2d32);
--accent:light-dark(#2471a3,#5dade2);--tint:light-dark(#e6f2ff,#1e3346);
--del:light-dark(#fde2e1,#5a2424);--ins:light-dark(#d9ecfb,#1e4466);
--sus:light-dark(#9a6400,#e0a640);--unv:light-dark(#b22222,#ff7b72);
--head:#2c3e50}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:64px}
body{margin:0;background:var(--bg);color:var(--ink);
font:16px/1.55 "Noto Sans",Antinoou,"Noto Naskh Arabic",system-ui,sans-serif;
overflow-x:clip}
.wrap{max-width:1000px;margin:0 auto;padding-inline:max(4vw,16px)}
header{background:var(--head);color:#fff;padding-block:clamp(24px,4vw,44px)}
h1{font-size:clamp(32px,5vw,46px);line-height:1.05;margin:0 0 6px;
font-weight:700}
header p{margin:6px 0;max-width:75ch;color:#dfe6ec}
header a{color:#9fd0f2}
header code{background:rgb(255 255 255/.12);color:#fff}
.bars{display:flex;flex-wrap:wrap;gap:4px;margin:18px 0 10px}
.bar{padding:8px 12px;white-space:nowrap;font-size:15px;color:#fff}
.bar b{font-size:24px;margin-right:4px}
.bar.certain{background:#3498db}.bar.suspected{background:#b9770e}
.bar.unverified{background:#c0392b}
.hw{font-family:Antinoou,serif}
nav{background:var(--bg);border-bottom:1px solid var(--line)}
@media(min-width:900px){nav{position:sticky;top:0;z-index:1}}
nav .wrap{display:flex;gap:4px;overflow-x:auto;padding-block:8px}
nav a{flex:none;padding:6px 10px;border-radius:6px;color:var(--strong);
text-decoration:none;font-size:14px;font-weight:600}
nav a:hover{background:var(--tint)}
section{margin-top:40px}
h2{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin:0;
color:var(--strong);font-size:28px;line-height:1.1}
h2 .col{color:var(--muted);font-size:17px;font-weight:500}
.links{margin:4px 0 12px;font-size:15px;color:var(--muted)}
a{color:var(--accent)}
ol{list-style:none;margin:0;padding:0;display:grid;gap:14px}
.f{background:var(--card);border:1px solid var(--line);border-radius:10px;
padding:14px 16px;border-left:5px solid #3498db}
.f.suspected{border-left-color:#b9770e}.f.unverified{border-left-color:#c0392b}
.f.problem{border-left-color:var(--unv);
background:light-dark(#fff6f5,#2d2223)}
.warn{margin:8px 0 0;font-size:15px;font-weight:600;color:var(--unv)}
.f.done>:not(.fh,.msg){opacity:.45}
.fh{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center}
.n{font-size:20px;font-weight:700;color:var(--strong)}
.tag{font-size:13px;font-weight:600;padding:1px 8px;border-radius:99px;
background:var(--tint);color:var(--accent)}
.suspected .tag{color:var(--sus);background:light-dark(#fbefd9,#3d2f14)}
.unverified .tag{color:var(--unv);background:light-dark(#fbe3e1,#45201f)}
.line{color:var(--muted);font-size:14px}
.accept{margin-left:auto;min-height:44px;background:#3498db;color:#fff}
.accept:disabled{background:var(--tint);color:var(--accent);cursor:default}
.problem:not(.done) .accept:disabled{background:var(--line);
color:var(--muted);cursor:not-allowed}
.msg{margin:8px 0 0;font-size:15px;color:var(--muted)}
.msg:empty{display:none}.msg.err{color:var(--unv)}
.why{margin:4px 0 10px;max-width:75ch}
.scan{margin:0 0 10px;background:#fff;border:1px solid var(--line);
border-radius:6px;overflow-x:auto;padding:4px}
.scan img{display:block;max-width:100%;height:auto}
.scan .ctx{opacity:.35}
.snip{display:grid;grid-template-columns:5.5em minmax(0,1fr);gap:10px;
align-items:center;margin-top:6px}
.snip b{font-size:14px;color:var(--muted);font-weight:600}
code{font:15px/1.5 ui-monospace,Menlo,Consolas,Antinoou,"Noto Naskh Arabic",
monospace;background:var(--code);padding:4px 8px;border-radius:5px;
white-space:pre-wrap;overflow-wrap:anywhere}
.why code{padding:1px 5px}
del,ins{text-decoration:none;border-radius:3px;padding:0 1px}
del{background:var(--del)}ins{background:var(--ins)}
del:empty,ins:empty{display:inline-block;width:2px;height:1.1em;
vertical-align:middle;background:var(--unv)}
button{font:600 14px "Noto Sans",sans-serif;border:0;border-radius:6px;
background:var(--strong);color:var(--bg);padding:0 14px;min-height:36px;
cursor:pointer}
:focus-visible{outline:3px solid #3498db;outline-offset:2px}
footer{color:var(--muted);font-size:14px;padding-block:40px}
@media(max-width:600px){.snip{grid-template-columns:minmax(0,1fr)}
.snip b{margin-bottom:-6px}}
"""

JS = """{
const buttons=[...document.querySelectorAll('.accept:enabled')];
const prog=document.getElementById('progress');
const done=b=>b.closest('.f').classList.contains('done');
function sync(){
prog.textContent=buttons.filter(done).length+' of '+buttons.length+' applied'}
async function accept(b){
const li=b.closest('.f'),msg=li.querySelector('.msg');
b.disabled=true;b.textContent='Applying…';msg.classList.remove('err');
try{const r=await fetch('/accept',{method:'POST',
headers:{'Content-Type':'application/json'},
body:JSON.stringify({n:Number(b.dataset.n)})});
msg.textContent=(await r.json()).message;
if(r.ok){li.classList.add('done');b.textContent='Applied'}
else{msg.classList.add('err');b.disabled=false;b.textContent='Retry'}}
catch(e){msg.textContent='The server is not running.';msg.classList.add('err');
b.disabled=false;b.textContent='Retry'}
sync()}
for(const b of buttons)b.addEventListener('click',()=>accept(b));
sync();
}"""

PAGE = (
    """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>$TITLE review</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?\
family=Noto+Sans:wght@400;500;600;700&family=Noto+Naskh+Arabic&display=swap">
<style>"""
    + CSS
    + """</style></head><body>
<header><div class="wrap">
<h1>$TITLE: $TOTAL findings</h1>
<p>Accept writes a fix into the sheet. <code>\\t</code> is the literal \
two-character token.</p>
<div class="bars">$BARS</div>
<p id="progress"></p>
<p>$NOTES</p>
</div></header>
<nav><div class="wrap">$NAV</div></nav>
<main class="wrap">$SECTIONS</main>
<footer class="wrap">Line crops are from the book scans. \
Sheet links follow the snapshot's row numbers: check the headword beside \
each.</footer>
<script>"""
    + JS
    + "</script></body></html>\n"
)


def merge(files: list[Path], title: str | None) -> dict[str, Any]:
    """Merge findings files, such as those of a review's subagents.

    Args:
        files: The findings files.
        title: The page's title, needed when there are several files.

    Returns:
        The merged findings, with their rows in book order.
    """
    specs = [json.loads(f.read_text("utf-8")) for f in files]
    if not specs:
        sys.exit("No findings*.json in the output directory.")
    if title is None and len(specs) > 1:
        sys.exit("Give a --title to merge several findings files.")
    rows = sorted(
        (r for s in specs for r in s["rows"]),
        key=lambda r: int(r["row"]),
    )
    clean = sorted(int(r) for s in specs for r in s.get("clean", []))
    seen = [int(r["row"]) for r in rows] + clean
    repeated = sorted({r for r in seen if seen.count(r) > 1})
    if repeated:
        print(f"Rows reviewed more than once: {repeated}")
    return {
        "title": title or specs[0]["title"],
        "clean": clean,
        "repeated": repeated,
        "skipped": {
            k: v for s in specs for k, v in s.get("skipped", {}).items()
        },
        "rows": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__.split("\n", maxsplit=1)[0],
    )
    parser.add_argument("out", type=Path)
    parser.add_argument("--book", choices=BOOKS, default="wiki")
    parser.add_argument("--tsv", type=Path)
    parser.add_argument("--title")
    parser.add_argument("--no-serve", action="store_true")
    args = parser.parse_args()
    spec = merge(sorted(args.out.glob("findings*.json")), args.title)
    book = BOOKS[args.book]
    page, fixes = build(spec, args.out, Snapshot(book, args.tsv or book.tsv))
    (args.out / "index.html").write_text(page, encoding="utf-8")
    (args.out / "fonts").mkdir(exist_ok=True)
    shutil.copy(FONT, args.out / "fonts" / FONT.name)
    if not args.no_serve:
        serve(book, args.out, fixes)


if __name__ == "__main__":
    main()
