---
name: kasser-margin-crum-pages
description: Kasser's Compléments prints the Crum page of its entries in the margin and running head; use it to audit Marcion IDs
metadata:
  type: reference
---

The Compléments scans print the Crum page and column beside entries (`237 a`
beside `ⲛⲟⲩϣⲥ`), and in the running head (`[235 b ⲛⲟⲩⲟⲩϩ]`). An unmarked entry
falls under the last marker above it.

**How to apply:** when auditing the `Marcion` column of `complements.tsv`, check
that the key's Crum page matches the margin. This separates homonyms and
near-homographs that a headword match can't. A marginal page doesn't prove that
Crum has the word: Kasser also slots new words in by alphabetical position.

To audit in bulk, OCR the scans with `tesseract <png> - -l eng tsv`. The margin
markers (`503b`) come through cleanly as single words at `left < 120` (column
a) or `left > 1850` (column b); `4` sometimes reads as `A`. Some markers
are missed, so treat a mismatch as a lead to check, not proof. Comparing
Kasser's French gloss with Crum's English gloss catches more errors than the
page check: homonyms often share a column.

Related: [[kasser-complements-scan-offset]]
