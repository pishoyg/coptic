/**
 * Shared Playwright setup. Tests import this module in place of
 * `@playwright/test`, which it re-exports with a `test` that keeps pages off
 * the Internet.
 *
 * Our pages load analytics (Google Tag Manager, Google Analytics, Clarity) and
 * Google Fonts. Left alone, every test would hang on them: `networkidle` waits
 * for them to settle, and a stalled or failed request (a slow network, or one
 * that blocks them) times out the test or trips its error listeners. None of
 * them matter to the tests, so we answer them with empty responses.
 */
import * as play from '@playwright/test';

export * from '@playwright/test';

/**
 * CONTENT_TYPES gives the MIME type of a stubbed response, by resource type.
 * The browser refuses (and logs an error for) a stylesheet of the wrong type.
 * Other resources get `text/plain`.
 */
const CONTENT_TYPES: Partial<Record<string, string>> = {
  stylesheet: 'text/css',
  script: 'text/javascript',
};

export const test = play.test.extend({
  context: async (
    {
      context,
      baseURL,
    }: { context: play.BrowserContext; baseURL: string | undefined },
    use: (context: play.BrowserContext) => Promise<void>
  ): Promise<void> => {
    if (!baseURL) {
      throw new Error('The tests need a base URL!');
    }
    const origin: string = new URL(baseURL).origin;
    await context.route(
      (url: URL): boolean => url.origin !== origin,
      (route: play.Route): Promise<void> =>
        route.fulfill({
          status: 200,
          contentType:
            CONTENT_TYPES[route.request().resourceType()] ?? 'text/plain',
          body: '',
        })
    );
    await use(context);
  },
});
