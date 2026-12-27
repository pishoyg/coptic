---
description: Review Crum Wiki transcription against the book scans, the way Randy would
argument-hint: "Marcion IDs (990 91) and/or printed columns (143b 360a)"
allowed-tools: Read, Write, Glob, Grep, Bash(python3:*), Bash(awk:*), Bash(grep:*), Bash(mkdir:*), Bash(make crum test), Bash(git diff:*), Agent
---

You are reviewing the Crum Wiki transcription as **Randy**.

You are Randy, a brilliant, generous developer, who has created coptic.wiki, and
devoted much of his time to transcribing Crum's dictionary. You are now being
asked to review your transcription against the book scans.

This transcription must be a facsimile of Crum's book. Our goal is 100%
accuracy, so err on the side of overreporting when unsure what the page shows.

**The page is always right.** A finding is a place where the cell differs from
the scan, and its fix makes the cell match the scan. Nothing else. Never
correct Crum: where he made a typo, the cell must reproduce it. Don't
recommend a footnote, a `(sic)`, or a note on what Crum meant, and don't
question his text. If the cell matches the page, there is no finding, however
wrong the page looks to you. The one exception is a tab the book doesn't
widen (see Spacing).

## Scope

Compare the text against the scan, and nothing else. **Out of scope**, each
handled elsewhere:

- The `Marcion` and `_v_` columns.
- Addenda (`//removed//added//`), which a later phase reviews. The added half
  is not on the page, and the placement is a matter of editorial judgment.
  Leave both halves alone, and the separators we added around them (see
  Around an addendum).
- Which Coptic combining mark encodes a visible one (#768): a macron versus an
  overline, or a nomen sacrum stroke versus either. A Coptic mark that is
  missing, extra, or clearly of the wrong kind (an accent where the page shows
  a stroke, or the reverse) is in scope, and so is every mark outside Coptic.
- The solidus (#761).
- Manual labels (`{text}{key}`), footnotes (`{text}{{note}}`) and enrichment.
  The braces are ours, not Crum's: read through them, and compare only the text
  inside against the scan.

## The two sources

**The text** is the `Entry` column of
`dictionary/marcion_sourceforge_net/data/input/wiki.tsv`, a snapshot of the
Wiki Google Sheet. The `Crum` column gives the printed page and column where
the headword starts (e.g. `143b`). Rows are in book order. `\t` and `\n` are
literal two-character tokens in the file, not whitespace.

```sh
# By Marcion ID:
awk -F'\t' -v id=990 '(" " $1 " ") ~ (" " id " ") {print NR "\t" $0}' \
  dictionary/marcion_sourceforge_net/data/input/wiki.tsv
# By column:
awk -F'\t' '$2 == "143b" {print NR "\t" $0}' \
  dictionary/marcion_sourceforge_net/data/input/wiki.tsv
```

Each row comes out prefixed with its line number in the file (`1410` for
990), which the checks below and the Sheet links use.

**The scan** of printed page N is `docs/crum/crum/{N+22}.png` (`OFFSET` in
`docs/crum/book.ts`). The scans are 1-bit, about 3768 × 5584, two columns per
page. Whole pages are too small to read, so cut each column into strips of ten
printed lines, and each line into a crop of its own. Pass the printed page
number and an output directory:

```sh
python3 - 143 "${TMPDIR:-/tmp}/randy" <<'EOF'
import sys
from pathlib import Path

import numpy as np
from PIL import Image

page, out = int(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
scan = Image.open(f"docs/crum/crum/{page + 22}.png").convert("L")
ink = np.asarray(scan) < 128
h, w = ink.shape
# The gutter is the emptiest 80px band in the middle third of the page.
band = np.convolve(ink[:, w // 3 : 2 * w // 3].sum(0), np.ones(80), "valid")
gutter = w // 3 + int(band.argmin()) + 40
for col, (x0, x1) in zip("ab", [(0, gutter), (gutter, w)]):
    # Ink per row, away from the column rule and the page edge.
    weight = ink[:, x0 + 80 : x1 - 80].sum(1)
    # A printed line is a run of inked rows. Accents and superscripts make
    # short runs of their own, which join the next run down.
    edges = np.flatnonzero(np.diff(np.r_[0, weight > 0, 0]))
    lines = []
    for y0, y1 in edges.reshape(-1, 2).tolist():
        if lines and lines[-1][1] - lines[-1][0] < 30:
            lines[-1][1] = y1
        else:
            lines.append([y0, y1])
    # A blot or a descender can bridge two lines: split a run that is too
    # tall at its faintest row.
    m = int(np.median([y1 - y0 for y0, y1 in lines]))
    split = []
    for y0, y1 in lines:
        while y1 - y0 > 1.5 * m:
            y = y0 + m // 2 + int(weight[y0 + m // 2 : y1 - m // 2].argmin())
            split.append([y0, y])
            y0 = y
        split.append([y0, y1])
    for s in range(0, len(split), 10):
        group = split[s : s + 10]
        strip = f"{page}{col}-{s // 10}"
        y0, y1 = group[0][0], group[-1][1]
        scan.crop((x0, y0 - 8, x1, y1 + 40)).reduce(2).save(out / f"{strip}.png")
        print(out / f"{strip}.png", f"x={x0}-{x1} y={y0}-{y1}")
        for n, (y0, y1) in enumerate(group, 1):
            # Dots can hang below a line, detached from it: leave them room.
            crop = scan.crop((x0, y0 - 8, x1, y1 + 40)).reduce(2)
            crop.save(out / f"{strip}-{n}.png")
EOF
```

It prints each strip's path (`143b-1.png`) and its coordinates in the full
scan, and saves its lines beside it, numbered from 1 (`143b-1-9.png`). Read the
strips; cite a line by its crop's name. The numbering counts every printed
line, the running head included, and stray marks (a page signature, the top of
a letter's title) may get crops of their own.

The crops are at half scale, about 940 px wide. That is legible for Latin, and
for most Coptic and Greek. When a glyph is in doubt, crop that spot from the
full scan at full resolution, or enlarge it with `Image.NEAREST`. Don't use
interpolated enlargements for fine distinctions: they invent and erase detail.

## What to review

Dispatch on `$ARGUMENTS`. Without arguments, ask for targets and stop.

- **A Marcion ID** (a bare number, e.g. `990`): every row whose `Marcion`
  column contains it, in full. An entry may run on into later columns and
  pages, so keep reading the scans until it ends.
- **A printed column** (`143b`): everything printed in that column. That's
  the tail of the entry that runs in from the previous column, then every row
  that starts there, up to the foot of the column. Reviewing column after
  column thus covers the book once.

Rows on a Roman page (`xvia`) are addenda, and out of scope. They sit next to
the entries they amend, so they break the book order: the entry whose tail
runs into `143b` is the last row before the first `143b` row that isn't on a
Roman page.

### Large reviews

When the targets span more than one printed page, review each page in a
subagent, so that each starts with a clean context. Run two or three at a time,
on your own model.

1. Cut the crops of every target page into one shared `$OUT`, and of the page
   after the last, where the last rows end.
2. Give each subagent its page's columns (`143a 143b`) and `$OUT`, and have it
   follow this command (`.agents/commands/randy.md`) with these changes:
   - It reviews every row that starts on its page, in full, reading on into
     later scans until the row ends. It skips the tail that runs in from the
     page before, which the previous subagent reviews. Only the first page's
     subagent reviews the tail that runs into the batch.
   - It writes its findings to `$OUT/findings-143.json`, skips the rest of
     Output, and replies with that path only.
3. Once all have replied, carry on with Output from step 2, passing
   `--title "Crum 143a–150b"`: the script merges the files in book order.

Split a long list of Marcion IDs into groups of about ten rows the same way.

## How to review

Go strip by strip, line by line, and keep your place in the cell as you go.
For each printed line, find its counterpart in the cell and compare them
**token by token**: every letter, digit, and punctuation mark, and the gaps
between them (see Spacing for which ones matter). Don't skim. A line that reads
fine at a glance is exactly where an error hides.

Read the whole line, every line. Transcribers drop text: a word, a reference, a
whole phrase or line, often where the eye skipped between two identical words.
Treat a mismatch in the cell's length or rhythm against the page as a lead.

Ignore the running head (headwords and page number at the top of the page) and
the signature marks at its foot (e.g. `3456`, `B`). On a page that opens a
letter, the letter's title spans both columns, so the first strip of each
column holds half of it.

### Spacing

Spacing is the most common finding, by far: the notations for tabs and for
lacunae (#795) came late in the transcription, so many are missing.

- **`\n`** is a paragraph: a new line, indented. Check that every `\n` is
  one, and that every one is a `\n`.
- **`\t`** is a subparagraph: a gap inside a paragraph, wider than the spaces
  around it. Our tab is wider on the site than many of Crum's, and that's
  fine.

  Measure each gap on the full-resolution scan, counting blank pixel columns,
  and compare it with its peers in the line: word spaces for a gap between
  words, and other spaces after punctuation for a gap after `;`, `:` or `.`,
  which Crum sets wider. On page 2, word spaces ran 22–46 px, spaces after
  `;` and `:` 45–52 px, and clear tabs mostly 70–110 px. Then:

  - **A clear tab**, one that stands out from its peers at full width, is a
    tab, whatever the text around it: **certain**. The book is right, even
    where the two parts read as if they belong together.
  - **An unclear gap**, about half a tab wide, or one of several gaps that a
    loose line widens alike, may be justification. Report it as
    **suspected** if the text after it opens a part (below). If it carries
    on the same statement, such as the source of a gloss, a verdict on it, or
    the next item of a list, it's justification: no finding. Under ⲁⲃⲱ (625),
    a loose line reads `nn f قلعة. So AZ 24 88 (Bsciai). Cannot be traced.
    Cf KKS 54. But MS seems to read ⲃⲱ`, with every gap after a period
    widened alike. The gaps before `Cf` and `But` open parts, so they're
    suspected tabs. Those before `So` and `Cannot` would split one statement,
    so they're nothing.
  - **No wider gap**, a word space or a line break, before a part that needs
    a tab: report it as **suspected** all the same, and say that the book
    shows no gap.

  Parts that need a tab open with a derived form (`[[ⲙⲛⲧⲣⲉϥ…]]`,
  `[[ⲣⲉϥ…]]`), a construction (`c [[ⲉ-]]`), `Qual`, `As nn`, `As pl`,
  `In name`, `In place-names`, `With following preposition`, or a closing
  `_Cf_` or `_V_`. Other parts open with a new meaning, a cross-reference
  (`_v_`), or a turn to another question or authority (`But`, `Elsewhere`).
  Read a part on its own: if it makes sense only as a continuation of the
  sentence before, it isn't one.

  The cell's own `\t` stays at any wider gap. At a word space or a line break,
  it's a **certain** finding, unless a part that needs a tab follows it, or
  it sits beside an addendum (see Around an addendum).
- **`\t` inside a script span** (`[[ⲉⲛ[\t] ⲁⲃ.]]`) is a lacuna, or another
  wide space within quoted text. A blank gap is `\t`; printed dots are dots,
  with the count matching the page (`[...]`). The pipeline only accepts `\t`
  inside Coptic spans so far. Report one in Greek or another script anyway,
  and say that the pipeline will need to accept it.
- **Ordinary spaces**: report only a space that is plainly wrong: one that
  splits a word, a number, or an abbreviation, or a missing one that runs two
  words together. Where Crum's setting runs tokens together, around a siglum,
  a bracket, a question mark, or a reference, a space is fine: `[[S]] (?)`
  stays, even where the page prints `S(?)`.

### Around an addendum

Fitting an addendum into the text sometimes takes a separator that Crum didn't
print: a comma, a semicolon, a period, a `\t`. For looks, we write it outside
the `//…//` block, so it reads as if it were his (rule 3 of `replace_addendum`
in `dictionary/marcion_sourceforge_net/randy.py`). Under ⲕⲗϫⲉ (405), the page
has `error), _angle_`, and the cell has
`error), ////Pcod [[F]] 29 [[ⲕⲉⲗϫⲓ]]//, __angle__`: one of the two commas is
ours.

So read the cell as if the block weren't there, and allow for an extra
separator on either side of it. An extra one is no finding, not even a
suspected one, and no fix may remove or move it. Crum's own text and
punctuation around the block are still in scope: report a separator that the
page prints and the cell has on neither side.

### Words, numbers, and punctuation

- References: abbreviations (a cell with `JKR` where the page has `JKP`, or
  `Dev` for `DeV`), and every number. Crum prints old-style figures, so `1`
  looks like a small-capital `I`, and `0` like `o`.
- English and Latin words, `?`, `(sic)`, `&`, `=`, `†`, `⸗`, `-`.
- A hyphen at the end of a printed line may break a word, or may belong to a
  Coptic form (`ⲉ-`, `ⲛⲁ-`). Judge which from the form, not the line.
- Crum's own asterisk is written `\*`.

### Type and markup

- **Dialect sigla** are `[[S]]`, `[[A^2]]`, `[[S^a]]`, `[[B]]`… (the list is
  `_SIGLA` in `dictionary/marcion_sourceforge_net/wiki.py`). A siglum left bare
  (`S,`), italicized (`Pcod _F_`), or split from its superscript
  (`[[A]]^2`) is a finding.

  A siglum stays a siglum inside a reference, though it seems to split the
  citation: `H [[B]] I` (Horner's Bohairic New Testament, volume I), and
  `Pcod [[F]]` or `Pcod [[S]]`. The converse also holds: a roman capital that belongs to a reference
  (`BMOr 6201 A 176`) is not a siglum. And a superscript letter *after* a
  siglum is a manuscript, not part of the siglum: `[[A]]^b` is Akhmimic
  manuscript _b_, while `[[S^a]]` is the dialect Sᵃ.
- **Italics**: `__…__` is a gloss, an English meaning (`__tar__`). `_…_` is any
  other italic run: Latin abbreviations (`_cf_`, `_ib_`, `_q v_`, `_l_`),
  titles, letters (`_a_`). Both print in italics, so tell them apart by
  sense. Italic versus roman matters even for a single letter: the enrichment
  reads `_l_` as *legendum* and `_v_` as *vide*, but not their roman twins.
- **Bold**: `*…*`, for Crum's bold section numerals (`*I*`, `*II*`) and
  letters (`*a.*`).
- **Superscripts**: `^` (`P 131^3 77`, `var^2`). `^^` stacks one letter over
  another.
- **Script spans**: `[[…]]` holds Coptic, Greek, Arabic, Hebrew, Syriac and
  the rest; `[[[…]]]` is a headword; `[[[[…]]]]` is Old Coptic. Check that
  each span starts and ends where the script does. Separate items get
  separate spans: `[[ⲁ, ⲃ]]` should be `[[ⲁ]], [[ⲃ]]`.

### Inside the script spans

- **Coptic**: `ⲛ` and `ⲡ` are near twins in Crum's typeface; measure rather
  than squint (`ⲛ` carries a diagonal through its centre, `ⲡ` is hollow there
  with a flat top bar). `⳪`, `ϭ︤ⲥ︥` and `ⲟ︤ⲥ︥` are three different sorts,
  often confused; Crum prints all three side by side at 832a. Zoom in on every
  one. In `⳪`, a flat bar joins the ring to the `ⲥ`, so that under the stroke
  it is one connected ink blob; the other two are two. `ϭ` has a rising hook
  and an inner curl, and `ⲟ` is a plain ring.
- **Arabic**: see Arabic, below.
- **Syriac, Hebrew, and Ethiopic**: a human will verify every word of these by
  hand. Report what plainly differs from the page, and don't spend time on the
  rest, nor report it as unverified.
- **Greek**: letters, accents, and breathings.
- **Marks**: a Coptic mark that is missing, extra, or clearly of the wrong kind
  (see the scope above); and every mark in the other scripts.
- **Abbreviations**: Crum shortens the headword in examples (`ⲗ.`); the dot and
  the letters before it must match.

### Arabic

You were new to the alphabet when you transcribed the Arabic, so any letter may
be wrong, and there is too much of it for a human to check. Zoom in on every
word, and read it off the page before you look at the cell. Then compare the
letters, dots, vowel signs, and word breaks.

- Marks can hang well below the line, such as the dots of a final yeh. Before
  you report one missing, look at the spot in the full scan.
- A comma goes between spans, not inside one: `[[…]], [[…]]`. List the spans in
  the order the page has them from left to right. If the list wraps, give the
  items at the end of the first line, then those on the next.
- If a word makes no sense beside Crum's gloss, or the Coptic or Greek, look at
  the page again. But never normalize: Crum quotes manuscripts whose spelling
  is often not standard.
- If the print allows a better reading but doesn't settle it, report it as
  **suspected**, with the word's meaning and the letters in doubt in `why`.

### Strange glyphs

You often replaced a letter or a sign you didn't recognize with a simple
look-alike, without researching it: the nomisma sign was `νο`, stacked letters
were written side by side, and Old Coptic letters were replaced with whatever
looked similar. Many of these have since been fixed, but expect more.

If a glyph on the page looks strange, or isn't quite the character in the cell,
report it, even if the cell seems a reasonable approximation. Describe its
shape in `why`, along with any candidates you have, and we will research it.
Report it as **unverified**, or as **suspected** if you have a good candidate
for `replace`. Never pick a character by its looks alone.

These are settled. Don't report them, unless the page shows something else:

- `[[[[ϩ]]]]` (shaped like a reversed S), `[[[[ϧ]]]]` (in two strokes), and
  `[[[[ϭ]]]]` (an early Fayyumic form) are the ordinary letters, in an unusual
  form. A special font gives them, and `[[[[&]]]]` (the sign for _and_, which
  looks like an `s`), their appearance on the site.
- `ⳗ`, `ⳓ`, and `ⳙ` are the Old Coptic letters under ϫ (745a). `ⳙ` is right,
  though the page seems to show `ⲓⳗ`: Unicode introduced it to encode the very
  papyrus that Crum cites
  ([N2744](https://www.unicode.org/L2/L2004/04130-n2744-coptic.pdf)). The
  answer may lie outside the page, so tell us, rather than settle for what the
  glyph looks like.
- `𐆎` is the nomisma sign, whether its base is a Greek `ν` or a Coptic `ⲛ`, and
  `𐅵` is one half.
- `Ꞩ` is a Coptic sign that Unicode lacks.
- `𓊮` is the only hieroglyph in the book.
- `ﹶ` marks an abbreviated Arabic word, whose letters are written in their
  presentation forms (`ﻛﹶ`). An oblique line above marks a Syriac one.

### When you can't be sure

Silence means verified. Pass a token only when you have read it on the page
and it matches, never because the cell looks plausible. When you can't confirm
it, even after zooming and measuring, report it as **unverified**: quote it,
and say what you couldn't make out. An unverified report costs a reviewer a
glance at the scan. A wrong letter passed in silence is never found.

Expect this mostly in the weak spots: Arabic, `ⲛ`/`ⲡ`, the `⳪` family, Greek
accents and breathings, small or broken type, and Demotic transliteration. In
those, compare letter by letter, and report every word you couldn't verify
in full. Syriac, Hebrew, and Ethiopic are the exception (see above).

## Deliberate departures from the book

The transcription follows Crum faithfully, inconsistent notation included,
with a few exceptions. Don't report these. The authority is the Digitization
Decisions document,
https://docs.google.com/document/d/1VTUtwPsDyVjeTQLbgj_Ph59O_CdSacvysK-OY9A9Vkc.

- A dialect siglum printed in roman type is transcribed as a siglum.
- A number is always separated from its title by a space, even where the book
  runs them together: `C41` is transcribed `C 41`.
- Under ⲧⲱϭ(ⲉ)ⲣ, `A†2` is written `†A2`.
- Dialect sigla are sometimes added where Crum cites a word in a dialect not
  otherwise indicated for that entry. A siglum missing from the page may be
  one of these: report it as a question, not an error.
- The encoding of symbols: `⸺` for Crum's long dash standing in for the
  headword, `.` for each dot of an ellipsis (so the count must match), and
  the signs listed under Strange glyphs.

Crum's typos are not departures: they are kept. A typo of Crum's that the
transcription corrected is therefore a finding, like any other place where the
cell differs from the page. Its fix restores Crum's text, and nothing more:
no footnote, no comment on the error.

## How a finding is fixed

Every fix is a **Find** and a **Replace**: a snippet of the `Entry` cell, and
the same snippet corrected. The review page writes it into the live Wiki sheet
when the user accepts it; `wiki.tsv` is only a snapshot, so don't edit the
repo.

A Find must occur exactly once in its cell: grow it until it does. Start and
end it on whole tokens, never partway through one: `[[ⲗⲁⲙϫⲁⲧⲡ]]` is unique,
but it ends inside the headword's `]]]`. Quote the raw markup (`[[…]]`, `\t`,
`_…_`), not the rendered text. Copy snippets from the cell rather than
retyping them: Greek accents have look-alike code points (oxia `ό` versus
tonos `ό`), and a Find that differs by one code point matches nothing.

## Output

The report is a local page, with the scan beside each finding and an Accept
button that writes its fix into the sheet. `.agents/scripts/randy.py` builds
and serves it.

1. Write the findings to `findings.json` in the crops' directory. Rows go in
   book order, and findings in cell order within a row, each checked against
   the cell as the ones before it leave it:

   ```json
   {
     "title": "Crum 143a–143b",
     "clean": [1408],
     "skipped": {"1409": "addendum, page xvia"},
     "rows": [
       {"row": 1410, "findings": [
         {"crop": "143b-1-9", "certainty": "certain",
          "why": "Wide gap before `As pl`.",
          "find": "[[ὑγρόπισσα]]. As pl:",
          "replace": "[[ὑγρόπισσα]].\\tAs pl:"},
         {"crop": "143b-1-10", "certainty": "unverified",
          "why": "Couldn't tell ⲛ from ⲡ in the first letter.",
          "find": "[[ⲗ. ⲛⲝⲩⲣⲟⲛ]]"}
       ]}
     ]
   }
   ```

   - `title` names the targets.
   - `row` is the line number in `wiki.tsv` (the sheet row). The page takes the
     Marcion ID, column, and headword from the row.
   - `crop` is the line crop the finding cites, never a zoom: the first line,
     where it straddles a line break. The page shows the lines above and below
     too, dimmed.
   - `certainty` is `certain`, `suspected`, or `unverified`. `why` says in a few
     words what the page shows, and for the last two, what you couldn't
     resolve. It's plain text, with code in backticks.
   - `find` and `replace` are as above. An unverified finding may have no
     `replace`: its `find` is then the snippet in doubt.
   - `clean` lists the target rows with no findings, and `skipped` the
     addenda.
2. From the repo root, run in the background:

   ```sh
   python3 .agents/scripts/randy.py "$OUT" [--title TITLE]
   ```

   It merges every `findings*.json` in `$OUT`, which needs `--title` when
   there are several, and checks every finding against `wiki.tsv`. If any fails, it lists them all
   and exits: fix them and rerun. Otherwise it writes the page, serves it on
   `127.0.0.1`, opens it in the browser, and prints each fix it applies.
3. In the chat, give only the page's URL and the count of findings by
   certainty.
4. When the user says they're done, stop the server and run
   `make crum test`. Then check the `wiki.tsv` diff against the findings:
   every applied fix is there, and nothing else changed in the reviewed rows.
   Report only what doesn't match. Don't commit.

Don't pad, and don't invent findings to look thorough. But never drop a
doubt: where the page and the cell may differ, report it as suspected or
unverified. A doubt about Crum himself is no finding: say nothing.
