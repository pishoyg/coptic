/* Main function for a KELLIA note. */
import * as kellia from './kellia.js';
import * as high from './highlight.js';
import * as dial from './dialect.js';
import * as browser from '../browser.js';
import * as head from '../header.js';
import * as paths from '../paths.js';
import * as log from '../logger.js';

/**
 * Mount the header of a KELLIA note.
 *
 * KELLIA notes only live on Anki, so, unlike Crum notes, they get no ⇐ / ⇒,
 * and no footer. The key links to the entry on Coptic Dictionary Online, much
 * like a Crum card's key links to its web version.
 *
 * See the NOTE at the top of `header.ts`: this must run synchronously, before
 * anything else changes the page.
 */
function mount(): void {
  const key: string | undefined = browser.noteKey();
  log.ensure(key, 'KELLIA note has no key!');
  head.mount(
    'header',
    head.home(),
    head.reports(),
    head.label(key, paths.copticDictionaryOnline(key)),
    head.reset(),
    // Search points to the Lexicon, rather than `<link rel=search>`, so it
    // works on Anki.
    head.search(paths.LEXICON)
  );
}

/**
 *
 */
function main(): void {
  mount();
  kellia.handle(document.body, new high.Highlighter(new dial.Manager(), []));
}

main();
