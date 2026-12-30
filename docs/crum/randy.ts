/**
 * Package randy defines the handlers shared by the books we transcribe, namely
 * Crum's dictionary (see `wiki.ts`) and Kasser's supplements to it (see
 * `kasser.ts`).
 */
import * as browser from '../browser.js';
import * as css from '../css.js';
import * as html from '../html.js';
import * as scan from '../scan.js';
import * as tool from '../tooltip.js';
import * as ccls from '../cls.js';
import * as cls from './cls.js';

// On an addendum element, the page number lives in a `data-page` attribute.
const DATA_PAGE = 'page';

// On a `.footnoted` wrapper, the footnote text lives in a `data-footnote`
// attribute.
const DATA_FOOTNOTE = 'footnote';

/**
 *
 * @param elem
 * @param {...any} content
 */
export function addFinePrint(
  elem: HTMLElement,
  ...content: (Node | string)[]
): void {
  const div: HTMLDivElement = document.createElement('div');
  div.append(...content);
  div.classList.add(cls.FINE_PRINT);
  elem.insertAdjacentElement('beforeend', div);
}

/**
 * Wire each addendum's mark. The mark shows a tooltip linking to the addenda
 * page, and - on a device that can hover - is itself a link to the same page,
 * so that it can be followed directly rather than through the tooltip.
 *
 * On a touchscreen, a tap is the only way to summon the tooltip, so the mark
 * must not be a link there; following it would preempt the tooltip, leaving no
 * way to see it.
 *
 * @param root
 * @param scanURL - Returns the URL of a page in the book's scan.
 */
export function handleAddenda(
  root: HTMLElement,
  scanURL: (page: string) => string
): void {
  root
    .querySelectorAll<HTMLElement>(css.c(cls.ADDENDUM))
    .forEach((elem: HTMLElement): void => {
      const page: string = elem.dataset[DATA_PAGE]!;
      const mark: HTMLElement = elem.querySelector(`:scope > .${cls.MARK}`)!;
      const url: string = scanURL(page);
      if (browser.hoverable()) {
        html.linkify(mark, url, ccls.HOVER_LINK);
      }
      tool.addTooltip(mark, [
        // TODO: (#0) Crum's additions and corrections can now come from the
        // body of the book, not just the front matter. Use of the word
        // `Addenda` in the tooltip may be inaccurate in such instances.
        html.anchor(url, 'Addenda (', ...scan.prettyPage(page), ')'),
      ]);
    });
}

/**
 * Wire a hover tooltip onto each `.footnoted` wrapper carrying a
 * `data-footnote`. The inner `.mark` keeps the footnote symbol visible to
 * flag the presence of a footnote, and is itself the tooltip's trigger.
 *
 * The footnote text in `data-footnote` is the raw HTML produced by the Python
 * pipeline (Coptic/Greek spans, italics, etc. all rendered before the footnote
 * was extracted). It is injected via `innerHTML` so that formatting is
 * preserved.
 *
 * @param root
 * @param enrich - Enriches the footnote's content, if the book has any
 * enrichment to apply.
 */
export function handleFootnotes(
  root: HTMLElement,
  enrich?: (content: HTMLElement) => void
): void {
  root
    .querySelectorAll<HTMLElement>(`.${cls.FOOTNOTED}[data-${DATA_FOOTNOTE}]`)
    .forEach((footnoted: HTMLElement): void => {
      const content: HTMLSpanElement = document.createElement('span');
      content.innerHTML = footnoted.dataset[DATA_FOOTNOTE]!;
      enrich?.(content);
      // We attach footnotes to the mark rather than the `.footnoted` parent to
      // avoid having too many tooltips at the same time, which would make the
      // display overwhelming.
      // The footnote itself is a tooltip that (usually) contains nested
      // tooltips! Footnoted text also (usually) has tooltips. If hovering the
      // footnoted text were to show the footnote, that could trigger too many
      // overlapping tooltips simultaneously!
      tool.addTooltip(footnoted.querySelector(css.c(cls.MARK))!, [content]);
    });
}
