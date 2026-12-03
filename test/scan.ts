/**
 * Exercise the next / prev navigation of the dictionary scans.
 *
 * When the search box holds a page number, navigating must keep it (and the
 * URL) in step with the page on screen. Any other query must be left alone.
 */
import * as play from '@playwright/test';
import * as crum from '../docs/crum/params.js';
import * as id from '../docs/crum/id.js';
import * as params from '../docs/params.js';
import * as paths from '../docs/paths.js';

/**
 * @param page - The Playwright page.
 * @returns The search box.
 */
function searchBox(page: play.Page): play.Locator {
  return page.locator(`#${id.SEARCH_BOX}`);
}

/**
 * @param page - The Playwright page.
 * @returns The query in the page's URL.
 */
function query(page: play.Page): string | null {
  return new URL(page.url()).searchParams.get(params.QUERY);
}

play.test(
  'next / prev update a page number in the search box',
  async ({ page }: { page: play.Page }): Promise<void> => {
    await page.goto(paths.lexicon('18a', paths.DAWOUD));
    const image: play.Locator = page.locator(`#${id.DAWOUD_SCAN}`);
    await play.expect(image).toHaveAttribute('alt', '18');

    // The column is dropped, since the step lands on no particular column.
    await page.locator('#next').click();
    await play.expect(searchBox(page)).toHaveValue('19');
    await play.expect(image).toHaveAttribute('alt', '19');
    play.expect(query(page)).toBe('19');

    await page.locator('#prev').click();
    await page.locator('#prev').click();
    await play.expect(searchBox(page)).toHaveValue('17');
    await play.expect(image).toHaveAttribute('alt', '17');
    play.expect(query(page)).toBe('17');
  }
);

play.test(
  'next / prev read a page number with diacritics',
  async ({ page }: { page: play.Page }): Promise<void> => {
    await page.goto(paths.lexicon('18̀', paths.DAWOUD));
    const image: play.Locator = page.locator(`#${id.DAWOUD_SCAN}`);
    await play.expect(image).toHaveAttribute('alt', '18');

    await page.locator('#next').click();
    await play.expect(searchBox(page)).toHaveValue('19');
    await play.expect(image).toHaveAttribute('alt', '19');
  }
);

play.test(
  'next / prev leave a word in the search box alone',
  async ({ page }: { page: play.Page }): Promise<void> => {
    await page.goto(paths.lexicon('ⲕⲱⲧⲉ', paths.BOOK));
    const image: play.Locator = page.locator(`#${id.CRUM_SCAN}`);
    await play.expect(image).not.toHaveAttribute('alt', '');
    const start = Number(await image.getAttribute('alt'));

    await page.locator('#next').click();
    await play.expect(image).toHaveAttribute('alt', String(start + 1));
    await play.expect(searchBox(page)).toHaveValue('ⲕⲱⲧⲉ');
  }
);

// A page number outside the book on view caps the scan to the book's edge.
// Stepping off the edge must do nothing, rather than rewrite the shared query
// to the edge page, which would drag the other scans along.
play.test(
  'next / prev do nothing at the edge of the book',
  async ({ page }: { page: play.Page }): Promise<void> => {
    // The Morphologiques starts on page 19.
    await page.goto(
      paths.lexicon('5', paths.IFAO, { [crum.MORPHOLOGIQUES]: String(true) })
    );
    const image: play.Locator = page.locator(`#${id.MORPHOLOGIQUES_SCAN}`);
    await play.expect(image).toHaveAttribute('alt', '19');

    await page.locator('#prev').click();
    await play.expect(searchBox(page)).toHaveValue('5');
    await play.expect(image).toHaveAttribute('alt', '19');
    await play
      .expect(page.locator(`#${id.CRUM_SCAN}`))
      .toHaveAttribute('alt', '5');
    play.expect(query(page)).toBe('5');
  }
);

// ZOOM_IN_DELTA is a wheel delta over a scan, which zooms in when negative.
const ZOOM_IN_DELTA = -300;

play.test(
  'reset restores the zoom and scrolls back to the top',
  async ({ page }: { page: play.Page }): Promise<void> => {
    await page.goto(paths.lexicon('100', paths.BOOK));
    const image: play.Locator = page.locator(`#${id.CRUM_SCAN}`);
    await play.expect(image).toHaveAttribute('alt', '100');
    const figure: play.Locator = image.locator('..');

    // Zoom in over the scan, then scroll down the page.
    await image.hover();
    await page.mouse.wheel(0, ZOOM_IN_DELTA);
    await play.expect(figure).not.toHaveCSS('transform', 'none');
    await page.evaluate((): void => {
      window.scrollTo({ top: 500, behavior: 'instant' });
    });
    play.expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

    await page.locator('#reset').click();
    await play
      .expect(figure)
      .toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    await play.expect
      .poll(async (): Promise<number> => page.evaluate(() => window.scrollY))
      .toBe(0);
  }
);

play.test(
  'N / P ignore the browser shortcuts',
  async ({ page }: { page: play.Page }): Promise<void> => {
    await page.goto(paths.lexicon('18', paths.DAWOUD));
    const image: play.Locator = page.locator(`#${id.DAWOUD_SCAN}`);
    await play.expect(image).toHaveAttribute('alt', '18');
    // The search box keeps its keys to itself.
    await searchBox(page).blur();

    await page.keyboard.press('Alt+KeyN');
    await page.keyboard.press('KeyN');
    await play.expect(searchBox(page)).toHaveValue('19');
    await play.expect(image).toHaveAttribute('alt', '19');
  }
);
