#!/usr/bin/env node

/**
 * Show our HTML pages, as rendered, with their changes highlighted.
 *
 * Usage: `./diff.ts [REV]`, where `REV` is a commit (`HEAD`), or a range
 * of commits (`origin/master..HEAD`). If absent, show the staged changes.
 *
 * `node-htmldiff` compares the pages. We only retrieve them from Git, and make
 * the result viewable outside our site.
 *
 * It has the following limitations:
 *   - It ignores changes to attributes (such as classes), except for links and
 *     images.
 *   - It ignores some changes to spacing, such as replacing a space with a
 *     non-breaking one.
 *   - We only pass it the body, so changes to the head are not shown.
 *   - The pages are static. We remove their scripts because our scripts modify
 *     the page, which could obscure what changed in the HTML. Loading the
 *     scripts would also require the use of a server instead of opening the
 *     file directly, which would (slightly) complicate the code.
 * We warn about a page if this leaves nothing to highlight. Otherwise, use
 * `git diff` if such changes matter.
 *
 * Known issue: The navigation list shows the names of the pages without their
 * directories, so pages that share a basename are indistinguishable.
 */

import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import diff from 'node-htmldiff';
import * as log from './docs/logger.js';

const SITE_DIR = 'docs';

// Some of our pages have their own <ins> and <del>. This class tells them
// apart from those that represent changes.
const CLASS = 'html-diff';

// The tags whose content is treated as one unit. The default list has `head`,
// which also matches `<header>`, thus hiding all subsequent changes.
const ATOMIC_TAGS = 'style';

/** A page that changed. An all-zero SHA means that the page doesn't exist. */
interface Change {
  file: string;
  oldSha: string;
  newSha: string;
}

const STYLE = `<style>
ins.${CLASS} { background: rgb(46 160 67 / 35%); text-decoration: none; }
del.${CLASS} {
  background: rgb(248 81 73 / 35%);
  text-decoration: line-through;
}
#${CLASS} { scroll-margin-top: 30vh; }
</style>`;

/**
 * Run a Git command.
 *
 * @param args - Arguments.
 * @returns The output.
 */
function git(...args: string[]): string {
  return childProcess.execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: Infinity,
  });
}

/**
 * Read pages from Git. We read them all at once, because starting a process for
 * each page takes much longer than comparing them.
 *
 * @param shas - The SHAs of the pages.
 * @returns A map from each SHA to the source of the page.
 */
function read(shas: string[]): Map<string, string> {
  const out: Buffer = childProcess.execFileSync(
    'git',
    ['cat-file', '--batch'],
    {
      input: shas.join('\n'),
      maxBuffer: Infinity,
    }
  );
  const pages = new Map<string, string>();
  let start = 0;
  for (const sha of shas) {
    // Each page is preceded by a line that has its SHA, type, and size in
    // bytes, and is followed by a newline.
    const content: number = out.indexOf('\n', start) + 1;
    const size = Number(out.toString('utf8', start, content).split(' ')[2]);
    pages.set(sha, out.toString('utf8', content, content + size));
    start = content + size + 1;
  }
  return pages;
}

/**
 * Split a page around the beginning of its body.
 *
 * @param source - The source of the page, or an empty string if it doesn't
 * exist.
 * @returns The head, including the opening tag of the body, and the content of
 * the body.
 */
function split(source: string): [string, string] {
  if (!source) {
    return ['', ''];
  }
  const page: string = source.replace(/<script.*?<\/script>/gs, '');
  const start: number = page.indexOf('>', page.indexOf('<body')) + 1;
  return [page.slice(0, start), page.slice(start, page.lastIndexOf('</body>'))];
}

/**
 * Render a page, with its changes highlighted.
 *
 * @param file - The path of the page.
 * @param oldPage - The old source, or an empty string if the page is new.
 * @param newPage - The new source, or an empty string if the page got deleted.
 * @returns HTML.
 */
function render(file: string, oldPage: string, newPage: string): string {
  const [oldHead, oldBody] = split(oldPage);
  const [newHead, newBody] = split(newPage);
  const body: string = diff(oldBody, newBody, CLASS, null, ATOMIC_TAGS);
  if (!body.includes(`class="${CLASS}"`)) {
    log.warn('No visible changes in', file);
  }
  const head: string = (newHead || oldHead)
    // Resolve relative links from the location of the page, rather than the
    // report.
    .replace('<head>', `<head><base href="${pathToFileURL(file).href}">`)
    // Developer mode reveals some content that is otherwise hidden.
    .replace('<body class="', '<body class="dev ');
  // Add an anchor to the first change.
  const anchored: string = body.replace(
    `class="${CLASS}"`,
    `id="${CLASS}" class="${CLASS}"`
  );
  return (
    `${head}${STYLE}${anchored}</body></html>`
      // Resolve root-relative links from the root of the site, rather than that
      // of the file system.
      .replace(/(href|src)="\/(?!\/)/g, `$1="${pathToFileURL(SITE_DIR).href}/`)
  );
}

/**
 * Write a report, and open it in the browser.
 */
function main(): void {
  const rev: string = process.argv[2] ?? '';
  // `^!` represents the range that consists of a single commit.
  const span: string = !rev
    ? '--cached'
    : rev.includes('..')
      ? rev
      : `${rev}^!`;
  // Each change is a description, followed by a path.
  const raw: string[] = git(
    ...['diff', '--raw', '-z', '--no-renames', '--no-abbrev', span],
    ...['--', `${SITE_DIR}/*.html`]
  )
    .split('\0')
    .slice(0, -1);
  if (!raw.length) {
    log.warn('No HTML changes in', rev || 'the index');
    return;
  }

  const changes: Change[] = [];
  for (let i = 0; i < raw.length; i += 2) {
    const [, , oldSha = '', newSha = ''] = raw[i]?.split(' ') ?? [];
    changes.push({ file: raw[i + 1] ?? '', oldSha, newSha });
  }
  const pages: Map<string, string> = read(
    changes
      .flatMap(({ oldSha, newSha }: Change): string[] => [oldSha, newSha])
      .filter((sha: string): boolean => !/^0+$/.test(sha))
  );

  const report: string = fs.mkdtempSync(path.join(os.tmpdir(), 'html_diff_'));
  let links = '';
  for (const { file, oldSha, newSha } of changes) {
    const target: string = path.join(report, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      render(file, pages.get(oldSha) ?? '', pages.get(newSha) ?? '')
    );
    links += `<a href="${encodeURI(file)}#${CLASS}" target="page">${
      path.parse(file).name
    }</a><br>`;
  }

  const index: string = path.join(report, 'index.html');
  fs.writeFileSync(
    index,
    `<meta charset="utf-8"><body style="display: flex; margin: 0">
    <nav style="height: 100vh; overflow: auto; padding: 0 1em">${links}</nav>
    <iframe name="page" style="border: 0; flex: 1; height: 100vh"></iframe>
    <script>document.querySelector('a').click()</script>`
  );
  // TODO: (#0) `open` only works on macOS!
  childProcess.execFileSync('open', [index]);
}

main();
