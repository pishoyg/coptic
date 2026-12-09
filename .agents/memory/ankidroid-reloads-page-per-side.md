---
name: ankidroid-reloads-page-per-side
description: AnkiDroid's legacy reviewer reloads the whole WebView page for each side; the card script then blocks first paint, so the screen blanks on Show answer
metadata:
  type: project
---

AnkiDroid's legacy reviewer (`AbstractFlashcardViewer.displayCardAnswer` →
`loadContentIntoCard` → `loadDataWithBaseURL`) renders the answer as a brand
new document. Anki Desktop, AnkiWeb, and AnkiDroid's new study screen keep one
document and swap the answer in with `_showAnswer`. See
[[anki-document-outlives-card]] for what that persistent document implies.

On the new document, nothing paints until the inline card script (inlined by
`flashcards/deck.py`) finishes, so the screen stays blank in between. This is
the AnkiDroid "blank flash on Show answer" (2026-11-29). In a Chromium
simulation with the CPU slowed 6×, the time to first paint was:

- Crum (366 KB script): about 740 ms on the first card, about 200 ms once the
  compiled script was cached.
- KELLIA (278 KB): 100–140 ms.
- Andreas (3 KB): about 25 ms.

Without the script, the card renders almost identically. Only the reserved
header and some link colors are missing.

This was measured while `docs/style.css` still turned Antinoou off on AnkiDroid
(`body:not(.android .card)`, removed 2026-12-09), so web fonts played no part.
They now load on AnkiDroid too, on every side. If the blank flash grows, check
the font load as well as the script.

**Why:** Playwright and Anki Desktop never reload between sides, so they can't
show this. Playwright's `page.screenshot` also waits for fonts. Use CDP
`Page.captureScreenshot` and `performance` paint entries instead.

**How to apply:** For any AnkiDroid-only rendering glitch, first suspect the
per-side reload. Script cost, first-paint timing, and all page state start from
scratch on every side.
