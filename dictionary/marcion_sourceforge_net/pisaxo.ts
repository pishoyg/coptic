#!/usr/bin/env npx ts-node

/**
 * Generate ⲡⲓⲥⲁϧⲟ's Bibliography in JavaScript from YAML.
 *
 * The YAML is the source of truth for the list of bibliographic sources cited
 * in Crum's text. This script renders it as a JavaScript module consumed by the
 * front-end. YAML is more human-friendly.
 *
 * YAML convention:
 * - `!reference` marks a prefix or postfix whose meaning is resolved by
 *   looking up another reference. It is rendered as the bare `REFERENCE`
 *   constant in JavaScript.
 * - `!annotation` marks a prefix or postfix whose meaning is resolved by
 *   looking up an annotation. It is rendered as the bare `ANNOTATION` constant
 *   in JavaScript.
 *
 * Schema:
 * The bibliographic shape is described twice and the two definitions must be
 * kept in sync by hand:
 * - `SCHEMA` (below): a Zod schema that validates the parsed YAML at build
 *   time.
 * - `Source` in `docs/crum/pisaxo.d.ts`: TypeScript declarations consumed by
 *   the front-end.
 * Adding, removing, or retyping a field requires editing both.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as yaml from 'js-yaml';
import type * as zod from 'zod';
import { z } from 'zod';
import * as log from '../../docs/logger.js';
import * as cls from '../../docs/crum/cls.js';
import * as orth from '../../docs/orth.js';
import { Marked, type Tokens } from 'marked';
import type * as sax from '../../docs/crum/pisaxo.js';

import { fileURLToPath } from 'url';
import { dirname } from 'path';

const DIRNAME: string = dirname(fileURLToPath(import.meta.url));
const YAML_PATH: string = path.join(DIRNAME, 'bib.yaml');
const JS_PATH: string = path.join('docs', 'crum', 'pisaxo.js');

// Each valueless YAML tag names the symbol that the emitted module exports
// for it. The YAML loader maps the tag to a sentinel string, guaranteed not to
// appear naturally in the bibliographic data, and the JS emitter rewrites the
// sentinel to the bare identifier of the symbol, which the emitted module
// defines as `Symbol(…)`.
const SYMBOLS = {
  '!reference': 'REFERENCE',
  '!annotation': 'ANNOTATION',
} as const satisfies Record<string, string>;

type SymbolName = (typeof SYMBOLS)[keyof typeof SYMBOLS];

/**
 * @param symbol
 * @returns The sentinel that stands for the given symbol until emission.
 */
function sentinel(symbol: SymbolName): string {
  return `MAGIC_${symbol}_SENTINEL`;
}

const SENTINELS: Set<string> = new Set<string>(
  Object.values(SYMBOLS).map(sentinel)
);

// A sentinel is a string, so it needs no member of its own.
const FIXES = z.record(z.string(), z.string().nullable()).optional();

// The schema below is the validation-time twin of the `Source` interface in
// `docs/crum/pisaxo.d.ts`. Keep the two definitions in sync — see the
// file-level docstring.
// NOTE: An absent field evaluates to `undefined`, while a field that has an
// empty placeholder evaluates to `null`.
// TODO: (#522) Some fields may not need to be optional when the data is more
// complete.
const SCHEMA: zod.ZodArray = z.array(
  z.strictObject({
    title: z.string().nullable(),
    description: z.array(z.string()).nonempty().optional(),
    variants: z.array(z.string()).nonempty(),
    postfixes: FIXES,
    prefixes: FIXES,
  })
);

const TAG_REGEX = /<([a-z]+)/gi;
const VALID_TAGS: Set<string> = new Set<string>([
  'a',
  'span',
  'i',
  'sup',
  'ul',
  'li',
]);

// A caret raises the run of letters, digits, and dashes that follows it, as
// in `129^1` or `133^1–2`. Markdown has no superscript of its own, and Crum's
// numbering of manuscripts and editions needs one.
const SUPERSCRIPT = /^\^([\p{L}\p{N}\-–]+)/u;

// Markdown conflates its two delimiters at each level of emphasis, rendering
// both `*…*` and `_…_` as `<em>`, and both `**…**` and `__…__` as `<strong>`.
// We keep them apart at both levels. The delimiter survives on the token's
// `raw` text, which is all the renderer needs to tell them apart.
// A bibliography hardly ever means the stress emphasis that `<em>` and
// `<strong>` mean, so three of the four readings are a class naming what the
// run of text IS, rather than a phrasing element:
// - `*…*` is a work TITLE, the bulk of a bibliography.
// - `**…**` is a CLUE: a token of the citation location, such as a volume
//   number or a postfix siglum, that helps the reader find the citation
//   within the description.
// - `__…__` is a dialect SIGLUM, which a handful of titles name when the
//   manuscript they describe is known by its dialect. Crum's text carries no
//   boldface, so the delimiter was free to take on the meaning.
// Only `_…_` stays typographic: italics that carry no emphasis, which is what
// `<i>` means — Latin words such as `penes`, and the like.
// Delimiters nest independently, so a link or an italicized phrase inside a
// title renders as written.
const MARKED = new Marked({
  extensions: [
    {
      name: 'superscript',
      level: 'inline',
      start: (src: string): number => src.indexOf('^'),
      tokenizer(src: string): Tokens.Generic | undefined {
        const match: RegExpExecArray | null = SUPERSCRIPT.exec(src);
        return match
          ? { type: 'superscript', raw: match[0], text: match[1]! }
          : undefined;
      },
      // The text consists of letters, digits, and dashes, so it needs no
      // escaping.
      renderer: (token: Tokens.Generic): string =>
        `<sup>${String(token['text'])}</sup>`,
    },
  ],
  renderer: {
    em(token: Tokens.Em): string {
      const parsed = this.parser.parseInline(token.tokens);
      if (token.raw.startsWith('_')) {
        return `<i>${parsed}</i>`;
      }
      return `<span class="${cls.TITLE}">${parsed}</span>`;
    },
    strong(token: Tokens.Strong): string {
      const parsed = this.parser.parseInline(token.tokens);
      const klass: string = token.raw.startsWith('_') ? cls.DIALECT : cls.CLUE;
      return `<span class="${klass}">${parsed}</span>`;
    },
  },
});

/**
 *
 * @param markdown
 * @returns
 * TODO: (#0) Verify that the Markdown is well-formatted.
 * As of the time of writing, our data has no asterisks. We should verify the
 * absence of asterisk characters (be it "*" or "&ast;") in the output.
 * We should also verify that brackets and parentheses are balanced, and links
 * are well-formed.
 */
function markdownToHTML(markdown: string): string {
  const parsed: string = MARKED.parse(markdown, { async: false }).trim();

  // Verify the input is inline: at most one paragraph. Multi-paragraph
  // input would have its paragraph boundaries dissolved by the `<p>`
  // strip and the newline-to-space collapse below, silently losing
  // semantic separation between paragraphs.
  const paragraphs: number = (parsed.match(/<p>/g) ?? []).length;
  log.ensure(
    paragraphs <= 1,
    'Expected inline markdown, got',
    paragraphs,
    'paragraphs:',
    markdown
  );

  const html: string = parsed
    // TODO: (#0) Consider retaining paragraphs. They should be harmless.
    .replace(/<\/?p>/g, '')
    // Normalize space in the generated HTML, in order to minimize the `diff`
    // resulting from users changing the spacing of the source data. Safe
    // because the inline check above rules out paragraph-separator newlines.
    .replaceAll('\n', ' ');

  // Ensure that all opening tags are known. Closing tags mirror opening
  // tags, so validating openers is sufficient.
  for (const match of html.matchAll(TAG_REGEX)) {
    const tag = match[1]!.toLowerCase();
    log.ensure(VALID_TAGS.has(tag), 'Invalid tag', tag, 'in', html);
  }

  return html;
}

type Mutable<T> = {
  -readonly [P in keyof T]: T[P];
};

/**
 * Ensure all reference keys are normalized. Variants, and postfix
 * names become keys in the front-end's reference MAPPING, where lookups
 * assume normalized input.
 *
 * @param sources
 */
function ensureNormalized(sources: sax.Source[]): void {
  for (const entry of sources) {
    for (const key of [
      ...entry.variants,
      ...Object.keys(entry.postfixes ?? {}),
      ...Object.keys(entry.prefixes ?? {}),
    ]) {
      log.ensure(orth.normalize(key) === key, 'Key is not normalized:', key);
    }
  }
}

/**
 *
 * @param record
 */
function convertFixes(record: Record<string, sax.Fix>): void {
  for (const [key, value] of Object.entries(record)) {
    // Sentinels are not Markdown.
    if (typeof value !== 'string' || SENTINELS.has(value)) {
      continue;
    }
    record[key] = markdownToHTML(value);
  }
}

/**
 *
 * @param data
 */
function convert(data: Mutable<sax.Source>[]): void {
  for (const entry of data) {
    if (entry.title) {
      entry.title = markdownToHTML(entry.title);
    }

    if (entry.description) {
      entry.description = entry.description.map(markdownToHTML);
    }

    if (entry.postfixes) {
      convertFixes(entry.postfixes);
    }

    if (entry.prefixes) {
      convertFixes(entry.prefixes);
    }
  }
}

/**
 *
 */
function main(): void {
  // Load the data.
  const raw: string = fs.readFileSync(YAML_PATH, 'utf8');
  for (const magic of SENTINELS) {
    log.ensure(!raw.includes(magic), 'Sentinel found in input:', magic);
  }
  const object: unknown = yaml.load(raw, {
    schema: yaml.CORE_SCHEMA.withTags(
      // Our tags are valueless, so each resolves to its sentinel, and rejects
      // any value it carries, which it would otherwise silently drop.
      // `identify` always declines, because we only ever load this file, never
      // dump it.
      Object.entries(SYMBOLS).map(
        ([tag, symbol]: [string, SymbolName]): yaml.TagDefinition =>
          yaml.defineScalarTag(tag, {
            resolve: (source: string) =>
              source === '' ? sentinel(symbol) : yaml.NOT_RESOLVED,
            identify: () => false,
          })
      )
    ),
  });

  // Validate the schema.
  const parsed: zod.ZodSafeParseResult<unknown> = SCHEMA.safeParse(object);
  if (!parsed.success) {
    log.fatal('Error parsing bibliography:', z.prettifyError(parsed.error));
  }

  ensureNormalized(parsed.data as sax.Source[]);

  // Convert Markdown to HTML.
  convert(parsed.data as Mutable<sax.Source>[]);

  // Restore the symbols.
  let json: string = JSON.stringify(parsed.data, null, 2);
  const symbols: SymbolName[] = Object.values(SYMBOLS);
  for (const symbol of symbols) {
    json = json.replaceAll(`"${sentinel(symbol)}"`, symbol);
  }

  // Write the output.
  const exports: string = symbols
    .map(
      (symbol: SymbolName): string =>
        `export const ${symbol} = Symbol('${symbol}');`
    )
    .join('\n');
  fs.writeFileSync(JS_PATH, `${exports}\nexport const DATA = ${json};`, 'utf8');
}

main();
