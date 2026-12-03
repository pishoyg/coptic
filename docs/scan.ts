/** Package scan defines the logic for a dictionary scan. */
/* eslint-disable max-lines */

// NOTE: This package is used in the browser, and also during validation. So we
// allow it to assert correctness, instead of trying to always fail gracefully.
import * as log from './logger.js';
import * as orth from './orth.js';
import * as dev from './dev.js';
import * as str from './str.js';
import * as head from './header.js';

// WORD_START matches a word that starts with a letter.
const WORD_START = /^\p{L}/u;

// WANT_COLUMNS is the list of the first columns we expect to find in the TSV.
const WANT_COLUMNS = ['page', 'start', 'end'];

// ZOOM_DOUBLING_DELTA is how much wheel delta (in pixels) doubles or halves
// the zoom: each event multiplies the scale by
// `2 ** (-deltaPixels(e) / ZOOM_DOUBLING_DELTA)`.
//
// Expressing the rate as a delta budget, rather than as a step per event,
// is what makes the zoom feel the same on both devices: a single trackpad
// flick spends roughly this much delta across its hundreds of tiny events,
// so it lands near a 2x zoom, while a mouse-wheel notch spends ~100px of it
// and so zooms ~15%.
const ZOOM_DOUBLING_DELTA = 500;

// PINCH_DOUBLING_DELTA is ZOOM_DOUBLING_DELTA's counterpart for a trackpad
// pinch, which browsers deliver as a wheel event with `ctrlKey` set, rather
// than as a gesture of its own. A pinch spends an order of magnitude less
// delta than a two-finger scroll of the same physical effort — a comfortable
// pinch is a few tens of pixels, not a few hundred — so charging it the
// scroll budget would leave the gesture users reach for first barely moving
// the zoom at all.
const PINCH_DOUBLING_DELTA = 50;

// PINCH_MAX_DELTA is the largest per-event delta (in pixels) we will read as
// part of a pinch. A pinch is not an event of its own: it arrives as a wheel
// event with `ctrlKey` set, which is also exactly what ctrl + mouse wheel
// sends. The two are told apart only by grain — a pinch reports many fine
// deltas, a mouse a few coarse notches — so a `ctrlKey` event this large is
// a mouse, and is charged the scroll budget. Were it charged the pinch
// budget, a single notch would quarter the zoom.
const PINCH_MAX_DELTA = 50;

// PIXELS_PER_LINE converts a line-mode wheel delta into pixels. Chromium
// values a line at ~33px — it reports the standard three-line notch as the
// ~100px quoted above — and reusing that factor makes Firefox agree with
// Chromium for the same mouse on the same machine, whatever the OS's
// lines-per-notch setting happens to be.
const PIXELS_PER_LINE = 33;

const MIN_SCALE = 0.2;
const MAX_SCALE = 10;

// RESET_DURATION_MS is how long a reset takes to ease the zoom / pan back,
// before the page scrolls back to the top.
const RESET_DURATION_MS = 300;

/**
 * Normalize a wheel delta to pixels.
 *
 * `deltaY` is only expressed in pixels when `deltaMode` is
 * `DOM_DELTA_PIXEL`. Chromium and WebKit always report pixels, but Firefox
 * reports a line-scrolling mouse in *lines* [1] — a delta of ~3 rather than
 * ~100 — which a delta-proportional zoom would read as very nearly no zoom
 * at all, leaving the wheel apparently dead. (A trackpad is a precise
 * device, and reports pixels in every browser; only a mouse reaches this.)
 *
 * [1] https://bugzilla.mozilla.org/show_bug.cgi?id=1057252
 *
 * @param e - Mouse wheel event.
 * @returns The event's vertical delta, in pixels.
 */
function deltaPixels(e: WheelEvent): number {
  switch (e.deltaMode) {
    case WheelEvent.DOM_DELTA_LINE:
      return e.deltaY * PIXELS_PER_LINE;
    case WheelEvent.DOM_DELTA_PAGE:
      // A page is a scrollport, so the viewport height is the pixel count.
      return e.deltaY * window.innerHeight;
    default:
      return e.deltaY;
  }
}

/**
 * The delta budget that an event's zoom is charged against.
 *
 * @param e - Mouse wheel event.
 * @returns `PINCH_DOUBLING_DELTA` if the event is a trackpad pinch,
 * `ZOOM_DOUBLING_DELTA` otherwise.
 */
function doublingDelta(e: WheelEvent): number {
  return e.ctrlKey && Math.abs(deltaPixels(e)) < PINCH_MAX_DELTA
    ? PINCH_DOUBLING_DELTA
    : ZOOM_DOUBLING_DELTA;
}

/**
 * Clamp a zoom scale to the permitted range.
 *
 * @param scale - Candidate scale.
 * @returns The scale, confined to `[MIN_SCALE, MAX_SCALE]`.
 */
function bounded(scale: number): number {
  if (scale > MAX_SCALE) {
    return MAX_SCALE;
  }
  if (scale < MIN_SCALE) {
    return MIN_SCALE;
  }
  return scale;
}

/**
 * IsActive answers whether a scan view is currently the active one on the
 * host page. It is supplied by callers so that this package does not need
 * to know about its host's mode-switching mechanism.
 *
 * Used by both `Dictionary` (for `head.EVENT.PREV` / `NEXT` and N / P
 * keydown) and `ZoomerDragger` (for `head.EVENT.RESET`), so each handler can
 * early-return when its scan is not the active view.
 *
 * Omit on pages that host a single scan: an absent predicate is treated
 * as always active.
 */
export type IsActive = () => boolean;

/** Language enumerates the languages we know how to deal with. */
export enum Language {
  COPTIC = 'coptic',
  GREEK = 'greek',
  ARABIC = 'arabic',
  ENGLISH = 'english',
}

/* SCRIPTS pairs each language with its script. */
const SCRIPTS: readonly [Language, RegExp][] = [
  [Language.COPTIC, /\p{Script=Coptic}/u],
  [Language.GREEK, /\p{Script=Greek}/u],
  [Language.ARABIC, /\p{Script=Arabic}/u],
  [Language.ENGLISH, /\p{Script=Latin}/u],
];

/**
 * Word represents a word that is lexicographically comparable to another word
 * of the same language.
 */
export interface Word {
  /**
   * Lexicographically compare two words.
   * @param other - The word we're comparing to.
   * @returns The truth value of `this <= other`.
   */
  leq(other: Word): boolean;
  /**
   * @returns The string representation of the word.
   */
  get word(): string;
}

/**
 * WordType is the type of a `Word` constructor, which takes as input the
 * string representation of the word.
 *
 * The constructor expects a nonempty word spelled only in `CHARS`, in either
 * normalization form (NFC or NFD), since index words arrive as typed in the
 * index, and queries arrive decomposed by `restrict`. It need not handle any
 * other character (including the capital form of a letter that `CHARS` only
 * admits in small form), which may corrupt the sort.
 */
export interface WordType {
  new (word: string): Word;
  /**
   * CHARS matches a single character that a word may contain, once decomposed
   * (NFD). Queries are stripped of all other characters (see `restrict`), and
   * index words may contain no others (verified in development only, see
   * `Index`). A type may admit a character only to ignore it when
   * sorting, such as the parentheses around a gloss in Dawoud.
   */
  // Word types implement CHARS as a static readonly member, which the naming
  // convention requires to be UPPER_CASE, unlike interface members.
  /* eslint-disable-next-line @typescript-eslint/naming-convention */
  readonly CHARS: RegExp;
}

/**
 * @param text - Text to restrict.
 * @param chars - Matches a single character.
 * @returns The characters of the text, decomposed (NFD) into base letters and
 * diacritics, that match `chars`. The case is preserved, so a capital letter
 * is dropped unless `chars` admits it.
 */
export function restrict(text: string, chars: RegExp): string {
  return Array.from(text.normalize('NFD'))
    .filter((c: string): boolean => chars.test(c))
    .join('');
}

/* MAPPING_START is the first printable ASCII character after the space. */
export const MAPPING_START = '!'.charCodeAt(0);

/**
 * Keyed is a word that sorts by a key, derived from the word by
 * language-specific normalization. Two words compare by their keys, using
 * the plain `<=` operator.
 */
export abstract class Keyed implements Word {
  private readonly key: string;

  /**
   * @param word - The string representation of the word.
   * @param key - Derives the sort key from the word, which is spelled only in
   * the characters of its type, in either normalization form (see
   * `WordType`). The key may drop or fold some of those characters (e.g.
   * turn punctuation into spaces), and need not handle any others. Keys
   * compare as they are, so a key whose word boundaries vary in spelling
   * (e.g. a run of spaces) should normalize them.
   */
  protected constructor(
    public readonly word: string,
    key: (word: string) => string
  ) {
    this.key = key(word);
  }

  /**
   * @param other - The word we're comparing to.
   * @returns The truth value of `this <= other`.
   */
  public leq(other: Keyed): boolean {
    return this.key <= other.key;
  }
}

/** Entry represents a dictionary page, where each page has a defined range,
 * specified by the so-called *guide words*.
 */
export interface Page {
  start: Word;
  end: Word;
  page: number;
}

// LATIN_COLUMNS maps the Latin column letters, read as a column after any
// character (e.g. the Roman numeral in `xva`).
const LATIN_COLUMNS: Readonly<Record<string, NonNullable<Column>>> = {
  a: 'a',
  b: 'b',
};

// COPTIC_GREEK_COLUMNS maps the Coptic and Greek column letters, read as a
// column only after a digit: override keys include Coptic headwords, many
// ending in `ⲁ` / `ⲃ`, so chopping after any letter would send `ϣⲁⲣⲁ` to
// the override for `ϣⲁⲣ`.
const COPTIC_GREEK_COLUMNS: Readonly<Record<string, NonNullable<Column>>> = {
  ⲁ: 'a',
  ⲃ: 'b',
  α: 'a',
  β: 'b',
};

/**
 * We often use the notation "${NUM}${COL}" to refer to a given column in a
 * page. For example, "1a" refers to the left column of page 1.
 * chopColumn removes the column from the page, if present, returning the page
 * number.
 *
 * The column may be typed as `a` / `b`, or, after a digit, as `ⲁ` / `ⲃ` or
 * `α` / `β` (see `COPTIC_GREEK_COLUMNS` for why). Either way, it is
 * returned as `a` / `b`.
 *
 * @param page - A page number, potentially containing a column.
 * @returns - The page number without the column.
 */
export function chopColumn(page: string): [string, Column] {
  const base: string = page.slice(0, -1);
  const col: string = page.slice(-1);
  const column: Column =
    LATIN_COLUMNS[col] ??
    (/\d$/.test(base) ? COPTIC_GREEK_COLUMNS[col] : undefined);
  return column ? [base, column] : [page, undefined];
}

/**
 * Render a page identifier (`"${NUM}${COL}"`, e.g. `1a`) as a sequence
 * of inline nodes.
 *
 * The input is expected to carry a column letter.
 *
 * @param page
 * @returns
 */
export function prettyPage(page: string): (Node | string)[] {
  const [num, col]: [string, string | undefined] = chopColumn(page);
  if (!col) {
    log.error('Page has no column:', page);
    return [num];
  }
  const i = document.createElement('i');
  i.textContent = col;
  return [`${num} `, i];
}

const SWAP_TOLERANCE = 10;

type Column = 'a' | 'b' | undefined;

/**
 * Target page: the page number, plus a column letter when one was determined.
 */
interface Target {
  page: number;
  column?: Column;
}

/**
 * A dictionary index, in a single language.
 *
 * NOTE: The index is parsed, and its words are normalized into sort keys, on
 * page load, rather than in an offline pipeline that would ship ready-made
 * keys. The scan indexes are tiny (~60 KB of TSV, ~2,000 pages across both
 * books, normalized in a few milliseconds), and negligible next to the
 * Xooxle indexes loaded on the same page (tens of megabytes), so it's not
 * worth the complexity of optimizing.
 */
export class Index {
  private pages: Page[];

  /**
   * @param index - The content of the index, in plain TSV format,with the first
   * three column being:
   * 1. Page number
   * 2. Page start word
   * 3. Page end word
   *
   * @param wordType - The type of words in this index. This should be a
   * constructor type that takes as input the string representation of the word,
   * which is retrieved from the index columns. The index words must be spelled
   * only in the characters of the type (see `WordType`), which is
   * verified in development only.
   */
  public constructor(
    index: string,
    private readonly wordType: WordType
  ) {
    const [header = [], ...rows]: string[][] = index
      .trim()
      .split('\n')
      .map((row: string): string[] => Index.toColumns(row));

    dev.play(() => {
      // Verify that the header has the expected column names.
      log.ensure(
        WANT_COLUMNS.every((col: string, idx: number) => header[idx] === col),
        header.slice(0, WANT_COLUMNS.length),
        'do not match the list of wanted columns',
        WANT_COLUMNS
      );
      // Verify the spelling of the words as typed in the index, rather than
      // as constructed, since a word type may rewrite them.
      for (const [page = '', ...words] of rows) {
        this.validateSpelling(page, words);
      }
    });

    this.pages = rows.map(([page, start, end]: string[]): Page => ({
      page: parseInt(page!),
      start: new wordType(start!),
      end: new wordType(end!),
    }));

    dev.play(this.validate.bind(this));
  }

  /**
   * @param s - String representation of a TSV row.
   * @returns The content of the columns of interest in the given row.
   */
  private static toColumns(s: string): string[] {
    return s
      .split('\t')
      .slice(0, WANT_COLUMNS.length)
      .map((l: string): string => l.trim());
  }

  /**
   * @param query - A lowercased search query. Characters that the words of
   * this index can't contain are ignored, so capital letters are lost unless
   * the word type admits them.
   * @returns The number of the page that the word in the query belongs to, or
   * `undefined` if the query has no characters of this index.
   */
  public pageOf(query: string): number | undefined {
    // TODO: (#0) A type may admit characters that it drops (see
    // `WordType.CHARS`), so a nonempty `word` may still construct an
    // empty one, which is fatal. Kasser's query `ⲋ-` restricts to `-`, which
    // its type strips. Require a letter instead (`/\p{L}/u.test(word)`).
    const word: string = restrict(query, this.wordType.CHARS);
    return word.trim() ? this.binarySearch(new this.wordType(word)) : undefined;
  }

  /**
   * Binary search for the first page whose end-word is >= the target.
   *
   * @param target - The word being searched for.
   * @returns The number of the matching page.
   */
  private binarySearch(target: Word): number {
    let left = 0;
    let right = this.pages.length - 1;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (target.leq(this.pages[mid]!.end)) {
        right = mid;
      } else {
        left = mid + 1;
      }
    }
    return this.pages[right]!.page;
  }

  /**
   * Verify that the words of a page start with a letter, and are spelled in the
   * characters of their type (see `WordType`).
   *
   * @param page - The page number, as typed in the index.
   * @param words - The words of the page, as typed in the index.
   */
  private validateSpelling(page: string, words: string[]): void {
    for (const word of words) {
      log.ensure(
        WORD_START.test(word) &&
          restrict(word, this.wordType.CHARS) === word.normalize('NFD'),
        'word on page',
        page,
        'does not start with a letter, or has foreign characters:',
        word
      );
    }
  }

  /**
   * Perform some validations on the index.
   * Some validations are strict, and would throw an exception if unmet.
   * Other types of errors are expected to be present, and would simply log a
   * warning.
   */
  private validate(): void {
    let swaps = 0;
    for (const [i, cur] of this.pages.entries()) {
      // Verify that the page number was parsed correctly.
      log.ensure(!isNaN(cur.page), 'Invalid page number at position', i);

      // Verify the word order on this page.
      if (!cur.start.leq(cur.end)) {
        swaps++;
        log.warn(
          'words on page',
          cur.page,
          'seem reversed:',
          cur.start.word,
          ',',
          cur.end.word
        );
      }

      const prev: Page | undefined = this.pages[i - 1];
      if (!prev) {
        continue;
      }

      // Verify page number sequence.
      if (cur.page !== prev.page + 1) {
        log.fatal('Non-consecutive page numbers:', `${prev.page}, ${cur.page}`);
      }

      // Verify the word order between this page and the next one.
      if (!prev.end.leq(cur.start)) {
        swaps++;
        log.warn(
          'going from page',
          prev.page,
          'to',
          cur.page,
          'words seem reversed:',
          prev.end.word,
          ',',
          cur.start.word
        );
      }
    }

    if (swaps) {
      log.warn('Swap count:', swaps);
    }
    log.ensure(
      swaps < this.pages.length / SWAP_TOLERANCE,
      'Dictionary of',
      this.pages.length,
      'pages has too many swaps:',
      swaps
    );
  }
}

/**
 * Lookup resolves search queries to pages, using a book's indexes.
 */
export class Lookup {
  // Maps a language to another, whose index searches the words written in the
  // letters of the former.
  private readonly aliases = new Map<Language, Language>();

  /**
   * @param indexes - The book's indexes, keyed by language. A word query is
   * searched in the index of its language, which is detected automatically.
   *
   * @param overrides - Map from a query string to its target page
   * identifier. The value is a string that may itself carry a trailing
   * column letter (`a` / `b`), and may also be another override key
   * (e.g. a Roman-numeral page like `xv`); `getPage` recurses to
   * resolve it. Looked up early on, so callers can route non-canonical query
   * forms to a specific page. Keys are matched against the query after it's
   * lowercased and stripped of spaces and diacritics, so they must be written
   * in that form.
   *
   * Keys may include a column suffix (e.g. `xva`) for finer control;
   * `getPage` first tries the full query, then falls back to the
   * column-chopped form. Any column letter on the resolved value
   * propagates out of `getPage` and is honored over a user-typed
   * column letter — see the `getPage` JSDoc for the priority rules.
   *
   * Defaults to no overrides.
   */
  public constructor(
    private readonly indexes: Partial<Record<Language, Index>>,
    private readonly overrides: Record<string, string> = {}
  ) {}

  /**
   * Search the words written in the letters of one language in the index of
   * another language. This is useful for a dictionary that spells the words of
   * a language in the letters of another (e.g. Greek in Coptic letters).
   *
   * @param from - The language of the letters.
   * @param to - The language whose index to search, or `undefined` to search
   * the index of `from` itself.
   */
  public alias(from: Language, to?: Language): void {
    if (to) {
      this.aliases.set(from, to);
    } else {
      this.aliases.delete(from);
    }
  }

  /**
   * @param query - A raw search query.
   * @returns The query as overrides and page numbers see it: lowercased,
   * without spaces or diacritics.
   */
  private static clean(query: string): string {
    return orth.cleanDiacritics(query.toLowerCase().replaceAll(/\s/g, ''));
  }

  /**
   * NOTE: This is deliberately stricter than `getPage`, which reads a page
   * number out of any query that contains one (e.g. `p18`). A caller that
   * rewrites page-number queries can only rewrite one that is nothing but a
   * page number, since it wouldn't know how to update the rest of it.
   *
   * @param query - A raw search query.
   * @returns Whether the query is nothing but a page number, optionally
   * followed by a column.
   */
  public static isPageNumber(query: string): boolean {
    const [base]: [string, Column] = chopColumn(Lookup.clean(query));
    return /^-?\d+$/.test(base);
  }

  /**
   * Resolve a search query to a `Target` (page number + optional
   * column).
   *
   * Resolution order (first match wins):
   *   1. **Override, exact match.** If the normalized query is itself
   *      a key in `overrides`, recurse on the override value. A column
   *      letter at the tail of the query is part of the lookup, so a
   *      key like `xva` can be registered independently of `xv`.
   *   2. **Override, column-chopped.** Strip the trailing column letter
   *      (if any) and look the base up in `overrides`. Used so that
   *      both `xv`, `xva`, and `xvb` resolve via the same override.
   *   3. **Page number.** If the query contains digits, extract the
   *      first decimal run and parse it, along with the column letter.
   *   4. **Word.** For each language whose script occurs in the query, in
   *      the order of `SCRIPTS`, search the index of that language (or of
   *      its alias, see `alias`), which ignores the characters that its
   *      words can't contain. The first language that yields a page wins.
   *      Columns are not inferred from word searches, so a word's trailing
   *      `a` or `b` stays part of it.
   *
   * Column priority: an override value's column wins over a column
   * the user typed at the top level. When both are present and
   * disagree, a warning is logged. Rationale: override entries
   * encode curator-supplied knowledge about which column a headword
   * lives in, so they should not be overridden by an incidental
   * typed suffix.
   *
   * @param query - The raw search query (any case, any whitespace).
   * @returns The resolved `Target`, or `undefined` when no rule fires.
   */
  public getPage(query: string): Target | undefined {
    const clean: string = Lookup.clean(query);
    // Words, unlike overrides and page numbers, keep their spaces and
    // diacritics for their language to normalize. Neither case nor the kind of
    // space makes any difference to them, though.
    query = query.toLowerCase().replaceAll(/\s/g, ' ');

    if (!clean) {
      return undefined;
    }

    // 1. Check overrides with the query as-is first.
    let override: string | undefined = this.overrides[clean];
    if (override) {
      return this.getPage(override);
    }

    // Check overrides with the trailing column letter chopped, so queries like
    // `xva` resolve to the override registered for `xv`. The override value is
    // itself a page identifier — possibly with its own column suffix, or itself
    // another override key — so we recurse through `getPage` to resolve it, and
    // propagate whatever column the chain ends on.
    const [base, column]: [string, Column] = chopColumn(clean);
    override = this.overrides[base];
    if (override) {
      const result: Target | undefined = this.getPage(override);
      if (!result) {
        log.error('Override', override, 'does not resolve for query', base);
        return result;
      }
      if (result.column && column) {
        log.warn(
          'Override',
          override,
          'resolves column',
          result.column,
          'while the query',
          base,
          'was followed by column',
          column
        );
      }
      result.column ??= column;
      return result;
    }

    const number: RegExpMatchArray | null = base.match(/-?\d+/g);
    if (number) {
      return { page: parseInt(number[0]), column };
    }

    // Search for a word in the index of its language, or of its alias.
    for (const [language, regex] of SCRIPTS) {
      if (!regex.test(query)) {
        continue;
      }
      const page: number | undefined =
        this.indexes[this.aliases.get(language) ?? language]?.pageOf(query);

      if (page !== undefined) {
        return { page };
      }
    }

    return undefined;
  }
}

/**
 * Options used to construct a `Scroller`.
 */
export interface ScrollerOptions {
  /** Integer basename of the first image (inclusive). */
  start: number;
  /** Integer basename of the last image (inclusive). */
  end: number;
  /** File extension (e.g. `'png'`). */
  ext: string;
  /** <img> element holding the book page. */
  image: HTMLImageElement;
  /**
   * Offset of the first interesting page in the book (skipping the intro
   * and such). It lets logical page numbers (as used in the index and shown
   * to the user) differ from the image basenames.
   *
   * For example: if the pages are numbered 1.jpg to 100.jpg, with 1-20
   * representing the introduction and 21.jpg being the actual page number
   * 1, then the offset is 20. Logical page 1 will open file 21.jpg.
   *
   * Defaults to 0.
   */
  offset?: number;
  /**
   * Path to the directory containing the images. Joined with the page-stem
   * filename when setting `img.src`. Defaults to the empty string, which
   * resolves filenames relative to the current document.
   */
  directory?: string;
}

enum CLS {
  /** CSS class applied by the `Scroller` to its column-highlight overlay. */
  COLUMN_HIGHLIGHT = 'column-highlight',
  A = 'a',
  B = 'b',
}

/**
 * Scroller scrolls through the pages of a book.
 */
export class Scroller {
  private readonly start: number;
  private readonly end: number;
  private readonly offset: number;
  private readonly ext: string;
  private readonly image: HTMLImageElement;
  private readonly directory: string;
  private readonly highlight: HTMLDivElement;
  // The page on screen, or `undefined` until the owner opens one via
  // `update`. Until then the host page's placeholder is displayed, and
  // there are no neighbors to step to.
  private currentPage: number | undefined = undefined;
  // Latest `src` assigned to the image. We compare against this to
  // detect re-navigation to the same page (where `img.src = sameValue`
  // would not refire `load`).
  private currentSrc = '';
  // Tracks the in-flight image load. Each new navigation aborts the
  // previous controller so a stale `load` callback from a superseded
  // navigation can't clobber the latest highlight.
  private pendingLoad: AbortController | undefined = undefined;

  /**
   * Construct a scroller.
   *
   * @param opts - See `ScrollerOptions` for the field-by-field contract.
   */
  public constructor(opts: ScrollerOptions) {
    this.offset = opts.offset ?? 0;
    this.ext = opts.ext;
    this.image = opts.image;
    this.directory = opts.directory ?? '';

    this.start = opts.start - this.offset;
    this.end = opts.end - this.offset;

    // The overlay is inserted as a sibling of the image, inside the same
    // parent (the `<figure>` for the existing scan pages). That parent
    // also receives the zoom / pan transform applied by `ZoomerDragger`,
    // so the highlight tracks the image automatically.
    this.highlight = document.createElement('div');
    this.highlight.classList.add(CLS.COLUMN_HIGHLIGHT);
    this.image.insertAdjacentElement('afterend', this.highlight);
  }

  /**
   * Update the display to the given target page.
   *
   * @param target - Page to open, plus an optional column. Pass `undefined`
   * — as an unresolved `Lookup.getPage` returns — to leave the scan where it
   * is, so that a query resolving nowhere does not yank the reader off the
   * page they are on.
   * @param target.page - Page number to open. Capped to our page range.
   * @param target.column - Column to highlight ('a' or 'b'). Omit to clear
   * the highlight — N / P navigation and queries without an explicit column
   * letter omit it, so the leftover highlight from a previous typed
   * `1a`/`1b` is cleared.
   */
  public update(target?: Target): void {
    if (!target) {
      return;
    }
    const page: number = this.clamp(target.page);
    this.currentPage = page;
    // Defer the highlight to the new image's `load` event so the
    // rectangle appears alongside the new scan rather than flashing
    // over the previous one. Until then the previous highlight stays
    // visible on the previous image, which is the visually consistent
    // state.
    this.updateDisplay(page, this.updateHighlight.bind(this, target.column));
  }

  /**
   * @param delta - Number of pages to step by (negative to step back).
   * @returns The page `delta` pages away from the one on screen, capped to
   * our page range, or `undefined` if there is none to step to: no page is
   * open yet, or the step would leave the book.
   */
  public neighbor(delta: number): number | undefined {
    if (this.currentPage === undefined) {
      return undefined;
    }
    const page: number = this.clamp(this.currentPage + delta);
    return page === this.currentPage ? undefined : page;
  }

  /**
   * @param page - Page number.
   * @returns The page number, capped to our page range.
   */
  private clamp(page: number): number {
    return Math.min(Math.max(page, this.start), this.end);
  }

  /**
   * Show the column highlight, or hide it when no column was given.
   *
   * @param column - Column letter to highlight, or `undefined` to clear.
   */
  private updateHighlight(column: Column): void {
    this.highlight.classList.toggle(CLS.A, column === 'a');
    this.highlight.classList.toggle(CLS.B, column === 'b');
  }

  /**
   * Update the image to the given page number, invoking `onLoad` once
   * the new image has actually rendered.
   *
   * Callers (the column-highlight overlay) need to know when the new
   * scan is on screen so their own DOM changes happen in sync with it
   * — applying them eagerly would let the overlay flash over the
   * previous page while the new one is still streaming in. Same-src +
   * already-loaded fires `onLoad` synchronously since
   * `img.src = sameValue` does not refire `load`.
   *
   * @param page - Page number. The value is NOT verified.
   * @param onLoad - Invoked once the requested image is on screen.
   */
  private updateDisplay(page: number, onLoad: () => void): void {
    const stem: number = page + this.offset;
    const newSrc: string = str.joinPaths(
      this.directory,
      `${stem.toString()}.${this.ext}`
    );

    this.image.alt = page.toString();

    // Cancel any prior pending load so its stale callback can't apply
    // a highlight that no longer matches the latest navigation.
    this.pendingLoad?.abort();

    if (newSrc === this.currentSrc && this.image.complete) {
      this.pendingLoad = undefined;
      onLoad();
      return;
    }

    this.pendingLoad = new AbortController();
    this.currentSrc = newSrc;
    this.image.addEventListener('load', onLoad, {
      once: true,
      signal: this.pendingLoad.signal,
    });
    this.image.src = newSrc;
  }
}

/**
 * Control position and zoom of an image.
 *
 * NOTE: This class was mostly written by GenAI, and I don't fully understand
 * it!
 */
export class ZoomerDragger {
  private scale = 1;
  private startX = 0;
  private startY = 0;
  private originX = 0;
  private originY = 0;
  private isDragging = false;
  /** The animation easing the image back to its place after a reset. */
  private resetAnimation: Animation | null = null;
  private readonly isActive: IsActive;
  /**
   * The element that receives the zoom / pan CSS transform. We transform
   * the image's parent rather than the image itself so that overlay
   * siblings (e.g. the `Scroller`'s column highlight) inherit the same
   * transform and stay aligned with the image at any zoom / pan.
   */
  private readonly transformTarget: HTMLElement;

  /**
   * @param image - <img> the dragger zooms and pans.
   * @param isActive - Predicate that answers whether this scan is the
   * active one on the host page. When the host serves multiple scans
   * behind a mode switcher, every scan's `ZoomerDragger` listens to the
   * same `head.EVENT.RESET`, so only the active one should perform the
   * reset. Omit on single-scan pages.
   */
  public constructor(
    private readonly image: HTMLImageElement,
    isActive?: IsActive
  ) {
    this.isActive = isActive ?? ((): boolean => true);
    this.transformTarget = image.parentElement!;
    this.addEventListeners();
  }

  /**
   * Register event listeners.
   *
   * The image-scoped listeners (wheel, mousedown) can't fire when the
   * image lives in a `display: none` ancestor; the document-level drag
   * listeners are latched off `this.isDragging`, which can only become
   * true via a mousedown on a visible image; so neither group needs
   * mode gating.
   *
   * The reset trigger is shared across scans (one `head.EVENT.RESET`), so we
   * gate the listener with `isActive` to restrict
   * reset to whichever scan is currently in view.
   */
  private addEventListeners(): void {
    // Mouse wheel over the image zooms it. The listener is scoped to the
    // image (not the document) so that scrolling outside the image scrolls
    // the page normally.
    this.image.addEventListener('wheel', this.handleZoom.bind(this), {
      passive: false,
    });

    // A mouse click starts dragging the image.
    this.image.addEventListener('mousedown', this.startDragging.bind(this));

    // Moving the mouse drags the image around.
    document.addEventListener('mousemove', this.dragImage.bind(this));

    // Lifting the mouse click stops dragging.
    document.addEventListener('mouseup', this.stopDragging.bind(this));

    document.addEventListener(head.EVENT.RESET, (): void => {
      if (this.isActive()) {
        this.reset();
      }
    });
  }

  /**
   * Handle the mouse wheel event.
   *
   * @param e - Mouse wheel event.
   */
  private handleZoom(e: WheelEvent): void {
    e.preventDefault();
    e.stopPropagation();

    // Zoom by the wheel delta, rather than by a fixed step per event. A
    // mouse reports a few coarse events per gesture (|deltaY| ~= 100), a
    // trackpad hundreds of tiny ones (|deltaY| ~= 1), so a fixed step lets a
    // single trackpad flick race all the way to a clamp. Scaling
    // exponentially also keeps the zoom multiplicative, so equal and
    // opposite deltas cancel out exactly.
    const scale: number = bounded(
      this.scale * 2 ** (-deltaPixels(e) / doublingDelta(e))
    );
    // Take the ratio from the *clamped* scale, so a zoom that the clamp
    // refuses does not pan the image either.
    const ratio: number = scale / this.scale;

    // Anchor the zoom at the pointer, keeping whichever pixel of the image
    // sits under the cursor there. Otherwise the image slides out from under
    // the cursor as it shrinks, and the remainder of the gesture — no longer
    // over the image, so no longer ours to preventDefault — scrolls the page.
    //
    // CSS maps a local point `p` to `origin + translate + scale * (p -
    // origin)`, so the transformed box's centre is precisely the image of the
    // transform origin. Holding the pointer fixed then reduces to nudging the
    // translation by the pointer's offset from that centre.
    const rect: DOMRect = this.transformTarget.getBoundingClientRect();
    const centerX: number = rect.left + rect.width / 2;
    const centerY: number = rect.top + rect.height / 2;
    this.originX += (1 - ratio) * (e.clientX - centerX);
    this.originY += (1 - ratio) * (e.clientY - centerY);
    this.scale = scale;
    if (this.isDragging) {
      // handleZoom moved the origin; rebase the drag so the next mousemove
      // does not snap the image by the anchoring offset.
      this.startX = e.clientX - this.originX;
      this.startY = e.clientY - this.originY;
    }

    this.updateTransform();
  }

  /**
   * Start dragging the image.
   *
   * @param e - Mouse event.
   */
  private startDragging(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    this.isDragging = true;
    this.startX = e.clientX - this.originX;
    this.startY = e.clientY - this.originY;
    this.image.style.cursor = 'grabbing';
  }

  /**
   * Move the image.
   *
   * @param e - Mouse event.
   */
  private dragImage(e: MouseEvent): void {
    if (!this.isDragging) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    this.originX = e.clientX - this.startX;
    this.originY = e.clientY - this.startY;

    this.updateTransform();
  }

  /**
   * Stop dragging the image.
   *
   * @param e - Mouse event.
   */
  private stopDragging(e: MouseEvent): void {
    // The listener is on the document, so it sees every mouseup on the page,
    // not just the ones ending a drag. Without this guard we would cancel and
    // stop the propagation of all of them — including clicks on the search
    // box, the mode buttons, and the pagination chips.
    if (!this.isDragging) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.isDragging = false;
    this.image.style.cursor = 'grab';
  }

  /**
   * Reset the image position, then scroll back to the top of the page, where
   * the search box is.
   *
   * The two steps run one after the other: the zoom / pan eases back while the
   * scan is still where the user is looking, and only then does the page
   * scroll. If the user prefers reduced motion, both jump instead.
   */
  private reset(): void {
    const from: string = this.transformTarget.style.transform;
    this.scale = 1;
    this.originX = 0;
    this.originY = 0;
    this.updateTransform();
    const to: string = this.transformTarget.style.transform;

    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)')
      .matches;
    const scroll = (): void => {
      window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' });
    };
    if (!smooth || !from || from === to) {
      // Nothing to ease back (or no easing wanted), so scroll right away.
      scroll();
      return;
    }
    // The animation doesn't fill, so the inline transform that
    // `updateTransform` just set holds once it ends.
    this.resetAnimation = this.transformTarget.animate(
      [{ transform: from }, { transform: to }],
      { duration: RESET_DURATION_MS, easing: 'ease-in-out' }
    );
    // A zoom or a drag that cancels the animation (see `updateTransform`)
    // takes over, so the page then stays where it is.
    this.resetAnimation.finished.then(
      (): void => {
        this.resetAnimation = null;
        scroll();
      },
      (): void => undefined
    );
  }

  /**
   * Update the style transform value.
   */
  private updateTransform(): void {
    // A zoom or a drag takes over from an ongoing reset, which would otherwise
    // keep overriding the transform until it ends.
    this.resetAnimation?.cancel();
    this.resetAnimation = null;
    // Translate must come before scale: CSS applies transforms
    // right-to-left, so the scale runs first in the element's local space
    // and the translate then moves the already-scaled image by raw screen
    // pixels. Reversing the order would scale the translate too, making
    // the image drift away from the pointer at any zoom != 1.
    this.transformTarget.style.transform = `translate(${this.originX.toString()}px, ${this.originY.toString()}px) scale(${this.scale.toString()})`;
  }
}

/**
 * Dictionary represents a searchable dictionary scan.
 *
 * The Dictionary listens to the shared search box's `input` event and
 * navigates to the matching page on each keystroke. It also turns the pages
 * on `head.EVENT.PREV` / `NEXT` and the N / P keys. Ownership of the
 * `?query=` URL param and the box's key handling lives in
 * `docs/crum/mode.ts`.
 */
export class Dictionary {
  /**
   * @param lookup - The dictionary lookup. Given a (well-formed) search query,
   * the lookup should supply us with the number of the page containing the
   * definition of the word in the query.
   *
   * @param scroller - The scroller updates the scan image given a page
   * number.
   * @param searchBox - The shared search box. The `Dictionary` listens to
   * its `input` event and searches on every keystroke.
   * @param landingPage - Page to open when the query is empty, or when the
   * initial query resolves nowhere. Defaults to 1.
   * @param isActive - Predicate that answers whether this scan is the active
   * one on the host page. When the host serves multiple scans behind a mode
   * switcher, their dictionaries share the same `#prev` / `#next` buttons
   * and the document keyboard listeners, so only the active one should turn
   * its pages. Omit on single-scan pages. See `IsActive` for the rationale.
   */
  public constructor(
    private readonly lookup: Lookup,
    private readonly scroller: Scroller,
    private readonly searchBox: HTMLInputElement,
    private readonly landingPage = 1,
    private readonly isActive: IsActive = (): boolean => true
  ) {
    this.searchBox.addEventListener('input', (): void => {
      // Clearing the box returns to the landing page. A nonempty query that
      // resolves nowhere, however, leaves the scan where it is, so that a
      // half-typed or foreign query does not yank the reader off their page.
      this.scroller.update(
        this.searchBox.value.trim() ? this.search() : { page: this.landingPage }
      );
    });
    this.addStepListeners();
    // Open the first scan: the initial query's page when it resolves, the
    // landing page otherwise. The `Scroller` opens nothing until told to,
    // so exactly one scan is ever fetched.
    this.scroller.update(this.search() ?? { page: this.landingPage });
  }

  /**
   * Alias a language to another in the lookup (see `Lookup.alias`).
   *
   * The scan only moves if the alias changes where the query resolves. So a
   * query that the alias doesn't concern, such as a page number, leaves the
   * reader on the page they are on, even if they have since navigated away
   * from the query's page.
   *
   * @param from - The language of the letters.
   * @param to - The language whose index to search, or `undefined` to search
   * the index of `from` itself.
   */
  public alias(from: Language, to?: Language): void {
    const before: Target | undefined = this.search();
    this.lookup.alias(from, to);
    const after: Target | undefined = this.search();
    if (after?.page !== before?.page || after?.column !== before?.column) {
      this.scroller.update(after);
    }
  }

  /**
   * Register the listeners that turn the pages.
   *
   * NOTE: When the host page mounts multiple dictionaries (e.g. the combined
   * Crum + Dawoud lexicon), every dictionary hears every `head.EVENT.PREV` /
   * `NEXT` on `document`, and registers its own document-level `keydown`
   * listener. Every handler below therefore must early-return when
   * `!this.isActive()`, otherwise one click or keystroke would turn every
   * scan. See the TODO on `head.EVENT`.
   */
  private addStepListeners(): void {
    document.addEventListener(head.EVENT.NEXT, (): void => {
      if (this.isActive()) {
        this.step(1);
      }
    });

    document.addEventListener(head.EVENT.PREV, (): void => {
      if (this.isActive()) {
        this.step(-1);
      }
    });

    document.addEventListener('keydown', (event: KeyboardEvent): void => {
      // TODO: (#203) N and P should be Help-panel shortcuts that dispatch
      // `head.EVENT.NEXT` and `head.EVENT.PREV`, like `r`, `d`, and `?`, so
      // the dictionary would only hear the events.
      // Leave the browser's shortcuts (e.g. Ctrl+P / ⌘P, which print) alone.
      if (!this.isActive() || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.code === 'KeyN') {
        this.step(1);
      } else if (event.code === 'KeyP') {
        this.step(-1);
      }
    });
  }

  /**
   * Step by the given number of pages from the one on screen.
   *
   * If the search box holds a page number (optionally followed by a column),
   * the box follows the step, so the query keeps pointing at the page on
   * screen. The column is dropped, since the step lands on no particular
   * column. The new number goes through an `input` event, just like a typed
   * one, so the URL and the other scans on the host page follow along. Any
   * other query (e.g. a word) is left alone, since no query of that kind
   * points at the new page (see `Lookup.isPageNumber`).
   *
   * NOTE: The box follows our logical page numbering, which runs past page 1
   * into zero and the negatives (e.g. stepping back from Crum's page 1 writes
   * `0`, for his page xxiv), rather than switching to the book's own numbering
   * of its front matter. Like a word, a Roman numeral in the box is left
   * alone.
   *
   * TODO: (#0) Figure out a way to store the page state in the URL when the
   * box holds no page number. Restore the `page` parameter?
   *
   * Does nothing if there is no page to step to (see `Scroller.neighbor`).
   *
   * @param delta - Number of pages to step by (negative to step back).
   */
  private step(delta: number): void {
    const page: number | undefined = this.scroller.neighbor(delta);
    if (page === undefined) {
      return;
    }
    if (!Lookup.isPageNumber(this.searchBox.value)) {
      this.scroller.update({ page });
      return;
    }
    this.searchBox.value = page.toString();
    this.searchBox.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /**
   * @returns The page matching the search box's current content, or
   * `undefined` when the query resolves nowhere.
   */
  private search(): Target | undefined {
    return this.lookup.getPage(this.searchBox.value);
  }
}
