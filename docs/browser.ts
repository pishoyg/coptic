/** Package browser defines generic browser and UI helpers. */

const SMALL_SCREEN_WIDTH = 500;

/**
 *
 * @param url
 * @param external
 */
export function open(url: string | null | undefined, external = true): void {
  if (!url) {
    return;
  }
  if (external) {
    window.open(url, '_blank', 'noopener noreferrer');
    return;
  }
  window.open(url, '_self');
}

/**
 * @returns Whether you're running on Firefox.
 */
export function firefox(): boolean {
  return navigator.userAgent.toLowerCase().includes('firefox');
}

/**
 * @returns Whether you're running on a Chromium-based browser (Chrome, Edge,
 * Opera, Brave, ...). Their user-agent strings all carry the "Chrome" token,
 * while Firefox and Safari do not.
 */
export function chromium(): boolean {
  return navigator.userAgent.toLowerCase().includes('chrome');
}

/**
 * @returns Whether you're running on Safari (WebKit). Every Chromium browser
 * also carries a "Safari" token in its user-agent string, so we additionally
 * require the absence of the "Chrome" token that they all add.
 */
export function safari(): boolean {
  return navigator.userAgent.toLowerCase().includes('safari') && !chromium();
}

/**
 * @returns
 */
export function smallScreen(): boolean {
  return window.innerWidth < SMALL_SCREEN_WIDTH;
}

/**
 * @returns Whether the primary pointing device can hover, which in practice
 * means a mouse or a trackpad rather than a touchscreen.
 *
 * Hover-invoked affordances (tooltips, most notably) are only reachable by
 * tapping on a device that can't hover, so anything that would otherwise
 * consume that tap has to step aside there. A browser that doesn't support
 * the media query falls through to `false`, which keeps the tap free.
 */
export function hoverable(): boolean {
  return window.matchMedia('(hover: hover)').matches;
}

/**
 * @returns Whether focusing a text input is likely to summon an on-screen
 * keyboard.A hybrid laptop with a
 * touchscreen and a mouse has touch input, but focusing an input does *not*
 * pop up a virtual keyboard there.
 *
 * Biased toward false positives: we only return `false` when we have strong
 * evidence of a hardware pointing device acting as the *primary* input
 * (fine pointer + hover capability). Anything else — coarse primary pointer,
 * no-hover primary, or ambiguous — returns `true`. Use when the cost of a false
 * positive is smaller than a false negative.
 */
export function virtualKeyboardLikely(): boolean {
  // A primary pointer that is `fine` AND can `hover` is, in practice, only
  // produced by a mouse or trackpad. On such devices the OS assumes a
  // hardware keyboard is also present and does not show an OSK on focus.
  // Negating this gives us a permissive default: phones, tablets, and any
  // browser that doesn't support these media queries all fall through to
  // `true`.
  return !hoverable() || !window.matchMedia('(pointer: fine)').matches;
}

/**
 *
 * @param rel - The name of the link.
 * @returns The `href` property of the link if found, or null if not found.
 */
export function getLinkHref(rel: 'next' | 'prev' | 'search'): string | null {
  const linkElement = document.querySelector(`link[rel="${rel}"]`);
  return linkElement instanceof HTMLLinkElement ? linkElement.href : null;
}

/**
 * ITEMPROP_KEY is the `itemprop` of the `<meta>` that holds a note's key. It
 * must match `_ITEMPROP_KEY` in `utils/page.py`.
 *
 * TODO: (#0) Move `itemprop` and `data-*` attribute names to their own
 * modules, the way IDs and classes live in `id.ts` and `cls.ts` (and `ids.py`
 * and `cls.py`).
 */
const ITEMPROP_KEY = 'key';

/**
 * @returns The key of the current note, read from its key `<meta>`, or
 * undefined on a non-note page.
 */
export function noteKey(): string | undefined {
  return document.querySelector<HTMLMetaElement>(
    `meta[itemprop="${ITEMPROP_KEY}"]`
  )?.content;
}

/**
 *
 * @param rel - The name of the link (such as `next`, `prev`, or `search`).
 * @param target - The value of the `target` parameter to pass to `window.open`.
 */
export function openLinkHref(
  rel: 'next' | 'prev' | 'search',
  target: '_self' | '_blank' = '_self'
): void {
  const href = getLinkHref(rel);
  if (href) {
    window.open(href, target);
  }
}

/**
 * Open the link marked as "next" in the HTML page.
 */
export function openNextLink(): void {
  openLinkHref('next');
}

/**
 * Open the link marked as "prev" in the HTML page.
 */
export function openPrevLink(): void {
  openLinkHref('prev');
}

/**
 * Open the link marked as "search" in the HTML page.
 */
export function openSearchLink(): void {
  openLinkHref('search', '_blank');
}

/**
 * @returns
 */
export async function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * @param event
 */
export function stopPropagation(event: Event): void {
  event.stopPropagation();
}

/**
 * @param event
 */
export function preventDefault(event: Event): void {
  event.preventDefault();
}

/**
 *
 * @param id
 */
export function scroll(id: string): void {
  document.getElementById(id)?.scrollIntoView();
}

/**
 *
 * @param text
 */
export function yank(text: string): void {
  void navigator.clipboard.writeText(text);
}

/**
 *
 * @param path
 * @returns
 */
export function stem(path: string): string {
  return path.split('/').pop()!.replace('.html', '');
}

/** The vertical extent of a box, relative to the viewport. */
interface Extent {
  top: number;
  bottom: number;
}

/**
 * Find the vertical extent of the part of an element that isn't clipped by
 * an ancestor with hidden overflow. A collapsed collapsible, for example,
 * clips its content to nothing, but leaves it laid out.
 *
 * @param el - The element.
 * @param clips - A cache of the extents of the ancestors' clipping boxes.
 * @returns The visible extent, or undefined if nothing of the element shows.
 */
function visibleExtent(
  el: HTMLElement,
  clips: Map<Element, Extent>
): Extent | undefined {
  let { top, bottom } = el.getBoundingClientRect();
  for (let a = el.parentElement; a; a = a.parentElement) {
    let clip: Extent | undefined = clips.get(a);
    if (!clip) {
      clip =
        getComputedStyle(a).overflowY === 'visible'
          ? { top: -Infinity, bottom: Infinity }
          : a.getBoundingClientRect();
      clips.set(a, clip);
    }
    top = Math.max(top, clip.top);
    bottom = Math.min(bottom, clip.bottom);
  }
  // Elements that aren't rendered have an empty box.
  return top < bottom ? { top, bottom } : undefined;
}

/**
 * Find an element, among those that match the query and are visible,
 * relative to the top edge of the viewport:
 * - `cur`: The element whose box crosses the edge, or the one nearest to it.
 * - `next`: The nearest element that starts below the edge.
 * - `prev`: The nearest element that starts above the edge.
 *
 * @param query - The query to filter elements.
 * @param target - The target.
 * @returns The requested element, or undefined if none qualifies.
 */
export function findElement(
  query: string,
  target: 'next' | 'prev' | 'cur'
): HTMLElement | undefined {
  // Elements whose top is within this many pixels of the edge count as
  // current: `next` and `prev` skip them, and `cur` picks them. Scrolling to
  // an element lands its top only near the edge, not exactly on it.
  const MIN_DELTA = 10;

  // The distance from the edge to the element's visible part.
  const distance = ({ top, bottom }: Extent): number => {
    if (target === 'next') {
      return top > MIN_DELTA ? top : Infinity;
    }
    if (target === 'prev') {
      return top < -MIN_DELTA ? -top : Infinity;
    }
    return Math.max(top - MIN_DELTA, MIN_DELTA - bottom, 0);
  };

  const clips = new Map<Element, Extent>();
  let best: HTMLElement | undefined;
  let bestDistance = Infinity;
  document.querySelectorAll<HTMLElement>(query).forEach((el) => {
    const extent: Extent | undefined = visibleExtent(el, clips);
    if (!extent) {
      return;
    }
    const d: number = distance(extent);
    if (d < bestDistance) {
      [best, bestDistance] = [el, d];
    }
  });
  return best;
}

/**
 *
 * @param query
 * @param target
 */
export function scrollToNextElement(
  query: string,
  target: 'next' | 'prev' | 'cur'
): void {
  findElement(query, target)?.scrollIntoView({ block: 'start' });
}

/**
 *
 * @param id
 */
export function click(id: string): void {
  document.getElementById(id)?.click();
}

/**
 *
 * @param id
 */
export function focus(id: string): void {
  document.getElementById(id)?.focus();
}

/**
 * Browsers strip text fragments (`#:~:text=`) from `location.href`.
 * The Navigation API's current entry keeps them on Chromium and Firefox, and
 * tracks later same-document navigations and `history.replaceState`.
 * The Navigation Timing entry is a fallback for browsers without the Navigation
 * API. It keeps text fragments on Chromium only, and only those of the URL that
 * loaded the page. WebKit hides text fragments from all of them.
 *
 * @returns The URL of the current page, with its text fragment if known.
 */
function urlWithDirective(): string {
  // The DOM typings declare `navigation` unconditionally, but some browsers
  // lack it.
  const nav: Navigation | undefined = (window as { navigation?: Navigation })
    .navigation;
  return (
    nav?.currentEntry?.url ??
    performance.getEntriesByType('navigation')[0]?.name ??
    window.location.href
  );
}

/**
 * Remove the URL fragment, be it an anchor (hash) or a text fragment.
 */
export function removeFragment(): void {
  // NOTE: We only reload when we actually detect a fragment in order to
  // minimize disruption. Reloading the page causes a small jitter.
  if (!urlWithDirective().includes('#')) {
    return;
  }

  const url = new URL(window.location.href);
  url.hash = '';
  window.history.replaceState('', '', url.toString());
  // Reload to get rid of the highlighting caused by the hash / fragment,
  // if any.
  window.location.reload();
}

const HEX = 16;

// Characters that `encodeURIComponent` leaves intact, but that are unsafe to
// leave unencoded in text fragments. The dash is unsafe except as part of the
// `-,` and `,-` separators; since `encodeURIComponent` escapes commas, every
// dash in an encoded component qualifies. The rest break the URL in plain-text
// contexts. For example, a `)` terminates a Markdown link (`[text](url)`), and
// some apps (e.g. Telegram) end the auto-detected link at such characters.
const FRAGMENT_UNSAFE_RE = /[!'()*]|(?<!,)-(?!,)/g;

/**
 * @param c - A single ASCII character.
 * @returns The percent-encoded character.
 */
function percentEncode(c: string): string {
  return `%${c.charCodeAt(0).toString(HEX).toUpperCase()}`;
}

/**
 * Returns the current page URL, re-encoding its Text Fragment, if any.
 * It specifically looks for an existing Text Fragment (#:~:text=) in the URL.
 * If found, it ensures that any dashes (-) within the text content are encoded
 * to %2D to comply with specific encoding requirements, while preserving
 * the syntax separators (-, and ,-).
 * This is to work around an issue in Chromium:
 * https://issues.chromium.org/issues/462468375
 * It also encodes the other characters in `FRAGMENT_UNSAFE_RE`.
 * @returns The URL, with the Text Fragment (if any) encoded.
 */
export function urlWithFragment(): string {
  const [baseURL, frag]: (string | undefined)[] = urlWithDirective().split(
    '#:~:text=',
    2
  );
  if (!baseURL || !frag) {
    return window.location.href;
  }

  const encoded: string = frag.replace(FRAGMENT_UNSAFE_RE, percentEncode);
  return `${baseURL}#:~:text=${encoded}`;
}

/**
 *
 * @param name
 * @returns
 */
export function getParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/**
 * Retrieve all values of the given URL parameter, in case it is present
 * several times.
 *
 * @param name
 * @returns
 */
export function getParamAll(name: string): string[] {
  return new URLSearchParams(window.location.search).getAll(name);
}

/**
 * Update the given URL parameter.
 *
 * @param name
 * @param value
 */
export function setParam(
  name: string,
  value: string | boolean | undefined | null
): void {
  setParams({ [name]: value });
}

/**
 * Update the given URL parameter.
 *
 * @param params
 */
export function setParams(
  params: Record<string, string | boolean | undefined | null>
): void {
  const url = new URL(window.location.href);

  for (const [name, value] of Object.entries(params)) {
    if (!value) {
      url.searchParams.delete(name);
    } else {
      url.searchParams.set(name, String(value));
    }
  }

  window.history.replaceState('', '', url.toString());
}

/**
 * @param textStart
 * @param prefix
 * @param suffix
 * @returns
 */
export function fragment(textStart: string, prefix = '', suffix = ''): string {
  /**
   *
   * @param text
   * @returns
   */
  function encode(text: string): string {
    return encodeURIComponent(text).replace(FRAGMENT_UNSAFE_RE, percentEncode);
  }

  textStart = textStart.trim();
  prefix = prefix.trim();
  suffix = suffix.trim();

  let frag: string = encode(textStart);
  if (prefix) {
    frag = `${encode(prefix)}-,${frag}`;
  }
  if (suffix) {
    frag = `${frag},-${encode(suffix)}`;
  }
  return frag;
}
