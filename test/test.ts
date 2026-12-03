/**
 * Ensure website pages load correctly.
 */

import * as play from '@playwright/test';
import * as paths from '../docs/paths.js';
import * as params from '../docs/params.js';
import * as crum from '../docs/crum/params.js';

/**
 * PAGES_TO_TEST defines the list of site pages to test.
 */
const PAGES_TO_TEST: string[] = [
  // Home
  paths.HOME,
  // Keyboard Instructions
  paths.KEYBOARD,
  // Lexicon
  paths.LEXICON,
  // Lexicon with Wiki
  paths.lexicon('light', undefined, { [crum.WIKI]: String(true) }),
  // Lexicon with a query
  paths.lexicon('light', undefined, {
    [params.FULL]: String(true),
    [params.REGEX]: String(true),
  }),
  // A Crum note (sample).
  paths.crum('1'),
  // Bible
  paths.BIBLE,
  // A Bible chapter (sample)
  paths.bible('genesis', '1'),
  // A Bible chapter whose citations contain non-ASCII characters. The
  // bibliography lookup matches them by prefix, so it breaks if the page and
  // `pisaxo.json` ever disagree on Unicode normalization. Genesis alone
  // wouldn't catch it: all of its citations are ASCII.
  paths.bible('ecclesiastes', '1'),
  // Crum scan
  paths.lexicon('v', paths.BOOK),
  // Kasser scans
  paths.lexicon('ⲕⲱⲧⲉ', paths.IFAO),
  paths.lexicon('ⲕⲱⲧⲉ', paths.IFAO, { [crum.MORPHOLOGIQUES]: String(true) }),
  // Dawoud scan
  paths.lexicon('18', paths.DAWOUD),
];

// Our test-environment detection relies on `navigator.webdriver` being true
// under Playwright. If Playwright ever stopped setting it, detection would
// silently evaluate to false in E2E runs, disabling many sanity checks and the
// error-throwing behavior. This test guards against that regression.
play.test(
  'navigator.webdriver is set under Playwright',
  async ({ page }: { page: play.Page }): Promise<void> => {
    await page.goto('/');
    const webdriver = await page.evaluate((): boolean => navigator.webdriver);
    play.expect(webdriver).toBe(true);
  }
);

/**
 * TRACKER_HOSTS lists third-party analytics domains that our pages load.
 * Their requests can fail for reasons outside our control, which would trip
 * the `requestfailed` listener below.
 */
const TRACKER_HOSTS: string[] = [
  'clarity.ms',
  'doubleclick.net',
  'google-analytics.com',
  'googleadservices.com',
  'googletagmanager.com',
];

/**
 * @param url - A request URL.
 * @returns Whether the URL belongs to one of the TRACKER_HOSTS or their
 * subdomains.
 */
const isTracker = (url: URL): boolean =>
  TRACKER_HOSTS.some(
    (host: string): boolean =>
      url.hostname === host || url.hostname.endsWith(`.${host}`)
  );

PAGES_TO_TEST.forEach((path: string): void => {
  play.test(
    `loads ${path} without errors`,
    async ({ page }: { page: play.Page }): Promise<void> => {
      // Block known trackers to prevent them from triggering listeners
      // and to speed up the 'networkidle' state.
      await page.route(isTracker, (route: play.Route) =>
        route.fulfill({ status: 200, body: '' })
      );

      // Add a listener to fail the test if we encounter any errors.
      page.on('pageerror', (error: Error): void => {
        throw new Error(error.message);
      });

      // Add a listener to fail the test if we log any error messages.
      page.on('console', (msg: play.ConsoleMessage): void => {
        if (msg.type() === 'error') {
          throw new Error(`Console Error: ${msg.text()}`);
        }
      });

      // Add a listener to fail the test if any of our requests fails. This is
      // necessary in order to catch failures to retrieve any resources (such as
      // CSS files, JavaScript files, images, ...).
      page.on('requestfailed', (request: play.Request): void => {
        throw new Error(`Request Failed: ${request.url()}`);
      });

      // Load the page.
      await page.goto(path, { waitUntil: 'networkidle' });
    }
  );
});

// Reset (`r`) reloads the page without its text fragment, to clear the
// highlighting. Browsers hide text fragments from `location.href`, so this
// relies on detecting them otherwise. A second, manually entered text fragment
// must also be detected, which the Navigation Timing entry alone used to miss.
play.test(
  'reset removes text fragments',
  async ({ page }: { page: play.Page }): Promise<void> => {
    const entry = (): Promise<string | null> =>
      page.evaluate((): string | null => navigation.currentEntry?.url ?? null);
    const note: string = paths.crum('1');

    for (const text of ['a', 'the']) {
      await page.goto(`${note}#:~:text=${text}`);
      play.expect(await entry()).toContain(`#:~:text=${text}`);
      await Promise.all([page.waitForEvent('load'), page.keyboard.press('r')]);
      play.expect(await entry()).not.toContain('#');
    }
  }
);
