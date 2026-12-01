---
name: crum-headword-count
description: Marcion roots map 1:1 onto Crum's non-`v` headwords; Crum's "3,308 independent words" is below his own headword count
metadata:
  type: reference
---

Every Marcion root (except 3 unattested: K3381, K3382, K3385) has its own
non-`v` row in `dictionary/marcion_sourceforge_net/data/input/wiki.tsv`, and
some roots cover two or more. So Marcion does not split Crum's entries; it
follows his headwords.

Crum's preface (scan `docs/crum/crum/3.png`) says "The total of recorded
independent words—ignoring the countless derived forms—is 3,308". His main
body has 3,421 non-`v` headwords, 3,390 without the 31 letters. The ~80
excess are headwords Crum himself didn't count as independent: stubs that say
"= X", "prob _l_ X", "v X", variant spellings filed under another letter, and
so on.

**How to apply:** to find entries that should be merged, read Crum's own
wording in `wiki.tsv` (non-`v` rows, grouped by Marcion key) rather than
comparing Marcion roots by meaning. A row's `_v_` flag marks pure
cross-references only; many unflagged stubs also just point elsewhere.
