---
name: crum-front-matter
description: Digest of Crum's preface, list of abbreviations, and additions/corrections, with links to their full text; the conventions they state (sigla, dialects, verse numbering, parentheses)
metadata:
  type: reference
---

The full text of Crum's front matter is in three memories:

| Text | Printed pages | Scans (`docs/crum/crum/`) |
|---|---|---|
| [[crum-preface]] | v–ix | `3.png`–`7.png` |
| [[crum-list-of-abbreviations]] | xi–xiv | `9.png`–`12.png` |
| [[crum-additions-and-corrections]] | xv–xxiv | `13.png`–`22.png` |

They are long, so grep them rather than reading them whole. Each says how to
find the scan page that a passage is on. The rest of this
file is a digest.

**What the preface says about reading an entry:**

- Punctuation and spacing "are meant to be taken seriously"; semicolons
  separate groups in meaning or usage.
- Bible verses follow the published Coptic editions, not the LXX or the
  English (see [[crum-daniel-3-swete-numbering]]). The list of abbreviations
  makes two exceptions: `Ps` follows the LXX, and `Si` follows Lagarde.
- Quotations keep the manuscript's spelling, uncorrected unless ambiguous.
- Examples run Bible first, then the Gnostic books, then Shenoute.
- "rare" after a group of dialect letters applies only to the last one.
- Dialect labels are loose, by his own admission, especially Sᶠ, Sᵃ, A², F.
- One manuscript may be cited under two designations.

**What the list of abbreviations covers:** sources, Bible books, grammatical
terms, dialects, and signs, all in one alphabetical list. Easy to misread:

- `Kg` is 1–2 Samuel and 1–2 Kings; `Sa` is Wisdom, `Si` is Ecclesiasticus;
  `Jud` is Judges; `Ap` is the Apocalypse.
- `diff` is a different reading, not useful for comparison; `l` is *legendum*;
  `c` is "constructed with".
- `( )` is a letter supplied by the editor, except in headings, where it
  marks variants or hypothetical forms.

`dictionary/marcion_sourceforge_net/bib.yaml` (section 1) has the sources from
this list, with fuller bibliography.

**Additions and Corrections:** each note is keyed by page and column, then line
(`11 up` counts from the bottom; `ult` is the last line). In `wiki.tsv` they
appear as `//removed//added//` inside the entry, or as rows on Roman pages.

**How to apply:** when a siglum, label, or convention in Crum is unclear, look
it up before guessing. Before reporting an error in Crum's text, check
whether his Additions already correct it.
