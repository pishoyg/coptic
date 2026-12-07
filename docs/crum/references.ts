import * as log from '../logger.js';
import * as tool from '../tooltip.js';
import * as cls from './cls.js';
import * as dev from '../dev.js';
import * as html from '../html.js';
import * as ann from './annotations.js';
import * as sax from './pisaxo.js';
import * as str from '../str.js';

export const MAPPING: Record<string, Reference> = {};

/**
 * Source wraps a raw source, caching its parsed title and description so
 * the HTML is parsed once per source rather than once per tooltip render.
 */
export class Source {
  private titleMemo?: DocumentFragment;
  private descriptionMemo?: HTMLUListElement;

  /**
   *
   * @param titleHTML
   * @param descriptionHTML
   */
  public constructor(
    public readonly titleHTML?: string | null,
    public readonly descriptionHTML?: string[] | null
  ) {}

  /**
   * @returns Deep copies of the parsed title's child nodes.
   */
  public title(): Iterable<Node> {
    if (!this.titleHTML) {
      return [];
    }
    if (!this.titleMemo) {
      this.titleMemo = new DocumentFragment();
      this.titleMemo.append(...html.parse(this.titleHTML));
    }
    return this.titleMemo.cloneNode(true).childNodes;
  }

  /**
   * @returns A deep copy of the parsed description list, empty if the source
   *   has no description.
   */
  public description(): HTMLElement[] {
    if (!this.descriptionHTML?.length) {
      return [];
    }
    if (!this.descriptionMemo) {
      const ul: HTMLUListElement = document.createElement('ul');
      this.descriptionHTML.forEach((innerHTML: string): void => {
        const li: HTMLLIElement = document.createElement('li');
        li.innerHTML = innerHTML;
        ul.append(li);
      });
      this.descriptionMemo = ul;
    }
    return [this.descriptionMemo.cloneNode(true) as HTMLUListElement];
  }
}

const SUFFIX_ANNOTATIONS: Record<string, string> = Object.fromEntries([
  ...Object.entries(ann.MAPPING)
    .filter(([_, annot]: [string, ann.Annotation]): boolean => annot.suffix)
    .map(([key, annot]: [string, ann.Annotation]): [string, string] => [
      key,
      annot.fixInterpretation,
    ]),
  // 'no' is absent from the canonical list of annotations, because it would
  // yield too many false positives.
  ['no', 'number'],
]);
const SUFFIX_ANNOTATION_RE = new RegExp(
  str.regex(Object.keys(SUFFIX_ANNOTATIONS)),
  'ug'
);

/**
 * Reference represents a particular way of citing a source in the text.
 */
export class Reference {
  private static readonly DATA_REF = 'ref';
  private static readonly DATA_SUFFIX = 'suffix';
  // Separates the abbreviations in `DATA_SUFFIX`. No abbreviation contains it.
  private static readonly SUFFIX_SEPARATOR = ',';

  /**
   *
   * @param source - Cited source.
   * @param variant - Abbreviation used to cite this source.
   * @param prefix - Optional.
   * @param postfix - Optional.
   */
  public constructor(
    // TODO: (#522) The `source` field should become required once all sources
    // are populated.
    public readonly source: Source | undefined,
    public readonly variant: string,
    public readonly prefix?: Fix,
    public readonly postfix?: Fix
  ) {}

  /**
   * @returns This reference's key in the `MAPPING` — the variant with its
   * prefix and postfix composed in, if it has them. `span` records it, and
   * `fromSpan` looks the reference back up by it, so the round trip holds by
   * construction.
   */
  public key(): string {
    return [this.prefix?.name, this.variant, this.postfix?.name]
      .filter((part: string | undefined): boolean => part !== undefined)
      .join(' ');
  }

  /**
   *
   * @returns
   */
  public tooltip(): HTMLElement[] {
    if (!this.source) {
      return [];
    }
    return [
      tooltip(this.variant, this.source.title()),
      ...this.source.description(),
      ...(this.prefix?.tooltip() ?? []),
      ...(this.postfix?.tooltip() ?? []),
    ];
  }

  /**
   * Build a <span> for this reference and wire its tooltip in one pass.
   * Annotations detected in `suffix` (e.g. manuscript or page-number tokens
   * that follow the abbreviation) are folded into the tooltip at construction
   * time, and recorded on the span (see `suffixOf`).
   *
   * @param content - Nodes/strings that make up the reference itself.
   * @param suffix - Suffix nodes/strings that follow the reference.
   * @returns
   */
  public span(
    content: Iterable<Node | string>,
    suffix: Iterable<Node | string> = []
  ): HTMLSpanElement {
    // We loop over `suffix` twice, so we make sure it's an array.
    suffix = Array.from(suffix);
    const annotations: [string, boolean][] = Array.from(
      Reference.suffixAnnotations(suffix)
    );
    const span: HTMLSpanElement = document.createElement('span');
    span.classList.add(cls.REFERENCE);
    span.dataset[Reference.DATA_REF] = this.key();
    if (annotations.length) {
      span.dataset[Reference.DATA_SUFFIX] = annotations
        .map(([abb]: [string, boolean]): string => abb)
        .join(Reference.SUFFIX_SEPARATOR);
    }
    span.append(...content, ...suffix);
    const tip: (Node | string)[] = [];
    if (ann.ib(span.textContent)) {
      tip.push(ann.ibidem(true));
    }
    tip.push(...this.tooltip());
    if (!tip.length) {
      // Avoid creating a tooltip that only consists of suffix annotations.
      // TODO: (#522) When all sources are populated, this check won't be
      // necessary.
      return span;
    }
    tip.push(
      ...annotations.map(([abb, italic]: [string, boolean]): HTMLElement =>
        tooltip(abb, [html.maybeI(SUFFIX_ANNOTATIONS[abb]!, italic)], italic)
      )
    );

    // Make all hyperlinks in the tooltip external.
    tip
      .filter((n: Node | string) => n instanceof Element)
      .forEach((node: Element): void => {
        node.querySelectorAll('a').forEach((a: HTMLAnchorElement): void => {
          a.target = '_blank';
          a.rel = 'noreferrer noopener';
        });
      });

    tool.addTooltip(span, tip);
    return span;
  }

  /**
   * Check whether the given span is a reference that bears the exact same key
   * as this reference.
   * NOTE: Non-load-bearing postfixes are also accounted for in the comparison.
   * This method evaluates to true only if all key components are identical.
   *
   * @param span
   *
   * @returns
   */
  public isSiblingOf(span: HTMLElement): boolean {
    return (
      span.classList.contains(cls.REFERENCE) &&
      Reference.fromSpan(span).key() === this.key()
    );
  }

  /**
   *
   * @param span
   * @returns
   */
  public isChildOf(span: HTMLElement): boolean {
    if (!span.classList.contains(cls.REFERENCE)) {
      return false;
    }
    const key: string[] = this.key().split(' ');
    const parts = Reference.fromSpan(span).key().split(' ');
    for (let i = 0; i + key.length <= parts.length; ++i) {
      if (
        parts.slice(i, i + key.length).every((val, idx) => key[idx] === val)
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   *
   * @param span
   * @returns
   */
  public static fromSpan(span: HTMLElement): Reference {
    return MAPPING[span.dataset[Reference.DATA_REF]!]!;
  }

  /**
   * @param span - A span built by `span`.
   * @returns The abbreviations found in its suffix, in order, whether or not
   * the span has a tooltip to show them in.
   */
  public static suffixOf(span: HTMLElement): string[] {
    return (
      span.dataset[Reference.DATA_SUFFIX]?.split(Reference.SUFFIX_SEPARATOR) ??
      []
    );
  }

  /**
   * Find the suffix tokens that match a known annotation abbreviation.
   *
   * @param suffix
   * @yields Each abbreviation, and whether it is italic.
   */
  private static *suffixAnnotations(
    suffix: Iterable<Node | string>
  ): Generator<[string, boolean]> {
    // NOTE: Ideally, this should consider the text as a whole, rather than
    // one node at a time.
    // Multi-node annotations are extremely rare. Indeed, multi-node *suffix*
    // annotations have never been encountered yet, so this is deemed
    // acceptable.
    for (const node of suffix) {
      const italic: boolean = node instanceof Element && node.nodeName === 'I';

      for (const match of html
        .textContent(node)
        .matchAll(SUFFIX_ANNOTATION_RE)) {
        yield [match[0], italic];
      }
    }
  }
}

/**
 *
 * @param name
 * @param interpretation
 * @param italic
 * @returns
 */
function tooltip(
  name: string,
  interpretation: Iterable<Node | string>,
  italic = false
): HTMLDivElement {
  const div: HTMLDivElement = document.createElement('div');
  div.append(
    html.classify(html.span(html.maybeI(name, italic), ': '), cls.ABBREVIATION),
    ...interpretation
  );
  return div;
}

/**
 * A fix is a prefix or a postfix. It is part of the source designation, NOT a
 * suffix. `Mani 1` and `Mani 2` are two whole citations naming two distinct
 * sources — not the reference `Mani` followed by a page number.
 */
class Fix {
  /**
   *
   * @param name
   * @param interpretation
   */
  public constructor(
    public readonly name: string,
    public readonly interpretation: sax.Fix
  ) {}

  /**
   * NOTE: A fix whose interpretation is null in `bib.yaml` contributes
   * NOTHING here. A null could be one of the following:
   * 1. A postfix that simply has no tooltip-worthy interpretation, such as one
   *    referring to a chapter within a book.
   * 2. A postfix emptied ON PURPOSE by consolidation (#671), such as `Mani`'s
   *    `K:` or `Pcod`'s `F:`. Its text was not lost: it moved into the
   *    entry's own `description`, under its own siglum, so that every
   *    citation shares the same tooltip, regardless of postfixes. See the
   *    postfix NOTE in `bib.yaml`.
   * 3. A placeholder that still needs to be filled out (#522).
   *
   * Either way, this makes correct output look broken, and it is worth
   * knowing before reporting a postfix as mis-parsed. `ShViK 9100 229` (under
   * ⲟⲩⲟⲉⲓⲛ, page 1) parses exactly right: `Sh` carries a real `Vi K` postfix,
   * and the longest-first match in `ENRICHMENT_RE` takes the whole `ShViK`.
   * Yet the tooltip reads only "Sh: … Vi: …", so the `K` looks as though it
   * were swallowed as a stray single-letter suffix. It was not. Grep
   * `bib.yaml` for the COMBINED key before concluding otherwise: the postfix
   * that appears to have gone missing is usually declared and merely silent.
   *
   * Note also that a `REFERENCE` fix renders the looked-up source's own
   * standard variant rather than the form Crum actually wrote, which
   * compounds the illusion.
   *
   * @returns
   */
  public tooltip(): HTMLElement[] {
    if (!this.interpretation) {
      return [];
    }
    if (this.interpretation === sax.REFERENCE) {
      return MAPPING[this.name]!.tooltip();
    }
    if (this.interpretation === sax.ANNOTATION) {
      const annot: ann.Annotation = ann.MAPPING[this.name]!;
      return [tooltip(this.name, [annot.fixInterpretation])];
    }
    return [tooltip(this.name, html.parse(this.interpretation))];
  }
}

/**
 * Add the given source to the mapping, including all space variants. A space
 * variant is obtained by deleting any number of spaces from a given string.
 * If the key has n spaces, this function adds 2^n entries to the MAPPING.
 *
 * @param key
 * @param reference
 */
function add(key: string, reference: Reference): void {
  const words: string[] = key.split(' ');
  /**
   *
   * @param index
   * @param current
   */
  function* spaceVariants(index: number, current: string): Generator<string> {
    const word: string | undefined = words[index];

    if (word === undefined) {
      // We've reached the end of the string.
      yield current;
      return;
    }

    // Branch 1: Keep the space.
    yield* spaceVariants(index + 1, `${current} ${word}`);

    // Branch 2: Remove the space.
    yield* spaceVariants(index + 1, current + word);
  }

  for (const variant of spaceVariants(1, words[0]!)) {
    log.ensure(MAPPING[variant] === undefined, 'duplicate key:', variant);
    MAPPING[variant] = reference;
  }
}

/**
 *
 * @param record
 * @returns
 */
function fixes(record: Record<string, sax.Fix> | undefined | null): Fix[] {
  return Object.entries(record ?? {}).map(
    ([name, interpretation]: [string, sax.Fix]): Fix =>
      new Fix(name, interpretation)
  );
}

// Add all the variants to the map.
sax.DATA.forEach((raw: sax.Source): void => {
  const source: Source | undefined =
    raw.title || raw.description?.length
      ? new Source(raw.title, raw.description)
      : undefined;

  // A citation bears at most one prefix and at most one postfix, either, or
  // both. `undefined` stands for the absence of one.
  const prefixes: (Fix | undefined)[] = [undefined, ...fixes(raw.prefixes)];
  const postfixes: (Fix | undefined)[] = [undefined, ...fixes(raw.postfixes)];

  for (const variant of raw.variants) {
    for (const prefix of prefixes) {
      for (const postfix of postfixes) {
        const reference = new Reference(source, variant, prefix, postfix);
        add(reference.key(), reference);
      }
    }
  }
});

dev.play(() => {
  sax.DATA.forEach((source: sax.Source): void => {
    for (const fix of [...fixes(source.prefixes), ...fixes(source.postfixes)]) {
      if (fix.interpretation === sax.REFERENCE) {
        log.ensure(fix.name in MAPPING, 'Unknown reference:', fix.name);
      } else if (fix.interpretation === sax.ANNOTATION) {
        log.ensure(fix.name in ann.MAPPING, 'Unknown annotation:', fix.name);
      }
    }
  });
});
