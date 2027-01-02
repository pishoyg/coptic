/** Package dialect defines Crum dialects. */
import * as css from '../css.js';
import * as log from '../logger.js';
import * as dial from '../dialect.js';

type SingleCharDialect =
  'S' | 'A' | 'L' | 'B' | 'F' | 'O' | 'M' | 'P' | 'V' | 'W' | 'U';
type DoubleCharDialect = 'Sa' | 'Sf' | 'Fb' | 'NH';
export type DIALECT = SingleCharDialect | DoubleCharDialect;

/**
 * For dialects that have a single-character code, we use the code as a keyboard
 * shortcut key. For the double-character dialect codes, we use an abbreviation,
 * which we define below.
 */
type DoubleCharDialectAbbrev = 'N' | 'a' | 'f' | 'b';

/**
 * DIALECT_KEY is a single-character dialect key. They are less recognizable and
 * less suited for use in UI, but useful in situations where you must have a
 * single-character dialect encoding.
 */
export type DialectKey = SingleCharDialect | DoubleCharDialectAbbrev;

type DICTIONARY = 'KELLIA' | 'Crum' | 'andreas';

/**
 */
export class Dialect extends dial.Dialect<DIALECT, string, DialectKey> {
  /**
   * @param code - Recognizable, UI-friendly, dialect code.
   * @param name - Full dialect name.
   * @param dictionaries - List of dictionaries where this dialect is used.
   * @param article - URL to an article about that dialect.
   * @param key - Single-character dialect key.
   * NOTE: You should provide a dialect key if the dialect has a
   * double-character code. If it's single-character, the code can be used as a
   * key.
   */
  public constructor(
    code: DIALECT,
    name: string,
    public readonly dictionaries: DICTIONARY[],
    article?: dial.Article,
    key?: DoubleCharDialectAbbrev
  ) {
    super(code, name, article, key);
  }

  /**
   * @returns - The name of the dialect, potentially containing anchors to
   * articles about the dialect.
   * - If an article is available for this dialect, we link it directly.
   * - Otherwise, this may be a composite dialect name (containing one or more
   *   dialect names within it), in which case we try to retrieve dialect
   *   articles from other dialects and link them.
   */
  public override *anchoredName(): Generator<string | HTMLElement> {
    if (this.article) {
      yield* super.anchoredName();
      return;
    }

    // For each word in the name, if it's the name of a dialect, return its
    // anchored name. Otherwise, return the word as plain text.
    for (const token of this.name.match(/(\w+|[^\w]+)/g)!) {
      yield* Object.values(DIALECTS)
        .find((dialect: Dialect): boolean => dialect.name === token)
        ?.anchoredName() ?? [token];
    }
  }
}

// NOTE: The entries of this record should be ordered according to the desired
// order of appearance in the UI.
export const DIALECTS: Record<DIALECT, Dialect> = {
  // S, A, L, B, and F, are the standard set of sigla of five major dialects of
  // Coptic. Along with O, they are used in both Crum and KELLIA.
  // B is the only one used in Andreas.
  // Border dialects are only used in Crum.
  S: new Dialect('S', 'Sahidic', ['Crum', 'KELLIA'], dial.Article.SAHIDIC),
  Sa: new Dialect(
    'Sa',
    'Sahidic with Akhmimic tendency',
    ['Crum'],
    undefined,
    'a'
  ),
  Sf: new Dialect(
    'Sf',
    'Sahidic with Fayyumic tendency',
    ['Crum'],
    undefined,
    'f'
  ),
  A: new Dialect('A', 'Akhmimic', ['Crum', 'KELLIA'], dial.Article.AKHMIMIC),
  L: new Dialect(
    'L',
    'Lycopolitan',
    ['Crum', 'KELLIA'],
    dial.Article.LYCOPOLITAN
  ),
  B: new Dialect(
    'B',
    'Bohairic',
    ['Crum', 'KELLIA', 'andreas'],
    dial.Article.BOHAIRIC
  ),
  F: new Dialect('F', 'Fayyumic', ['Crum', 'KELLIA'], dial.Article.FAYYUMIC),
  Fb: new Dialect(
    'Fb',
    'Fayyumic with Bohairic tendency',
    ['Crum'],
    undefined,
    'b'
  ),
  O: new Dialect(
    'O',
    'Old Coptic',
    ['Crum', 'KELLIA'],
    dial.Article.OLD_COPTIC
  ),

  // NH is only found in Marcion (part of Crum).
  NH: new Dialect('NH', 'Nag Hammadi', ['Crum'], dial.Article.NAG_HAMMADI, 'N'),

  // The following dialects are only found in KELLIA (TLA).
  // M is a major Coptic dialect that is regrettably unrepresented in Crum. He
  // preceded its discovery.
  M: new Dialect('M', 'Mesokemic', ['KELLIA'], dial.Article.MESOKEMIC),
  P: new Dialect('P', 'Proto-Theban', ['KELLIA'], dial.Article.PROTO_THEBAN),
  V: new Dialect(
    'V',
    'South Fayyumic Greek',
    ['KELLIA'],
    dial.Article.DIALECTS
  ),
  W: new Dialect(
    'W',
    'Crypto-Mesokemic Greek',
    ['KELLIA'],
    dial.Article.DIALECTS
  ),

  // Greek (usage unclear) is only used in KELLIA (TLA).
  U: new Dialect('U', 'Greek (usage unclear)', ['KELLIA']),
} as const;

/* NON_STANDARD includes non-standard dialects that show in the text. They don't
 * have all the functionality that a standard dialect has.
 * Use them carefully, and only if you're confident that you won't use any
 * unsupported functionality.
 */
export const NON_STANDARD: Record<string, Dialect> = {
  // 'Of' occurs once in reference to Chester Beatty's Isaiah glosses.
  Of: new Dialect('Of' as DIALECT, 'Old Fayyumic', []),
  // The non-standard sigla below occur a handful of times, but they're assumed
  // to be intentional. (Even if they weren't, the book needs to be produced
  // truthfully.)
  Saf: new Dialect(
    'Saf' as DIALECT,
    'Sahidic with Akhmimic / Fayyumic tendency',
    []
  ),
  Sb: new Dialect('Sb' as DIALECT, 'Sahidic with Bohairic tendency', []),
  Bf: new Dialect('Bf' as DIALECT, 'Bohairic with Fayyumic tendency', []),
  // Lycopolitan is a major dialect, albeit with a both a standard and a
  // non-standard siglum.
  A2: new Dialect('A2' as DIALECT, 'Subakhmimic (Lycopolitan)', []),
};

/**
 * KASSER maps the dialects in Kasser's sigla to their names. A dialect is
 * lowercased when it occurs in a superscript.
 * NOTE: Keep the sigla below in sync with
 * `dictionary/marcion_sourceforge_net/kasser.py`, which validates them.
 */
const KASSER: Readonly<Partial<Record<string, string>>> = {
  S: DIALECTS.S.name,
  A: DIALECTS.A.name,
  A2: DIALECTS.L.name,
  B: DIALECTS.B.name,
  F: DIALECTS.F.name,
  M: DIALECTS.M.name,
  P: DIALECTS.P.name,
  O: DIALECTS.O.name,
  // Kasser introduces H as ‘achmouninique’, and G as ‘bachmourique?’.
  H: 'Hermopolitan',
  G: 'Bashmuric',
  // X is an undetermined dialect. It only occurs in superscripts, usually next
  // to another dialect. See `interpretSuperscript` for when it stands alone.
  X: 'other',
};

const INFLUENCE_RE = /a2|[a-z]/g;
const SUPERSCRIPT_RE = /^([:*]?)((?:a2|[sabfmphgox]){1,2})$/;

// NOTE: Only the names of dialects are capitalized. Remarks are lowercase, like
// the marks that they interpret.
const ARCHAIC = 'archaic';
const VULGAR = 'vulgar or lapsus';
const PERHAPS_VULGAR = 'perhaps vulgar or lapsus';

/**
 * RESERVATIONS maps the subscripts that may follow `o` to their
 * interpretations.
 */
const RESERVATIONS: Readonly<Record<string, string>> = {
  '(h)': 'hapax legomenon',
  '(h ?)': 'perhaps hapax legomenon',
  '(qq)': 'quelques cas',
  '(vl)': VULGAR,
  '(vl ?)': PERHAPS_VULGAR,
};

const ARCHAIC_AND_VULGAR = 'archaic and vulgar';

const SUBSCRIPTS: ReadonlyMap<string, string[]> = new Map<string, string[]>([
  ['o', [ARCHAIC]],
  ['vl', [VULGAR]],
  ['o·vl', [ARCHAIC_AND_VULGAR]],
  ['vl·o', [ARCHAIC_AND_VULGAR]],
  ...Object.entries(RESERVATIONS).flatMap(
    ([mark, meaning]: [string, string]): [string, string[]][] => [
      [mark, [meaning]],
      [`o${mark}`, [ARCHAIC, meaning]],
    ]
  ),
  // Irregular spellings of the above.
  ['(?)vl', [PERHAPS_VULGAR]],
  ['vl?', [PERHAPS_VULGAR]],
  ['vg', [VULGAR]],
]);

/**
 * @param mark - A superscript in one of Kasser's sigla.
 * @returns The interpretation of the superscript, if it's valid.
 */
function interpretSuperscript(mark: string): string[] | undefined {
  const match: RegExpExecArray | null = SUPERSCRIPT_RE.exec(mark);
  if (!match) {
    return undefined;
  }
  const names: string = match[2]!
    .match(INFLUENCE_RE)!
    .map((influence: string): string => KASSER[influence.toUpperCase()]!)
    .join(' / ');
  const tendency: string =
    match[2] === 'x'
      ? 'with a tendency towards an undetermined dialect'
      : `with ${names} tendency`;
  // A colon marks an artificial mixture: the work of a scribe who writes a
  // dialect that they know poorly, rather than an intermediate dialect.
  // Kasser doesn't explain an asterisk inside a superscript, so neither do we.
  return [match[1] === ':' ? `${tendency} introduced by the scribe` : tendency];
}

/**
 * Interpret a siglum from Kasser's supplements to Crum. It consists of an
 * optional asterisk, a dialect, and any number of superscripts and subscripts.
 * It may also be an orphan subscript, bearing no dialect.
 *
 * NOTE: We interpret each mark independently of the dialect. Some sigla may
 * require special handling, because the Compléments Morphologiques defines them
 * as a whole:
 * - Hˣ, Hˣᵐ, etc. are a particular variety of H.
 * - Bₒ is archaic Bohairic.
 *
 * @param el - The element bearing the siglum.
 * @param morphologiques - Whether the siglum is from the Compléments
 * Morphologiques, rather than the Compléments.
 * @returns The interpretation of each part of the siglum, starting with the
 * dialect. Unknown parts are reported and omitted.
 */
export function interpretKasser(
  el: HTMLElement,
  morphologiques: boolean
): string[] {
  // NOTE: The dialect may span several nodes: A² is `A<sup>2</sup>`.
  let base = '';
  const marks: string[] = [];
  const add = (meanings: string[] | undefined, mark: string): void => {
    if (!meanings) {
      log.error('Unknown mark', mark, 'in Kasser siglum', el.textContent);
      return;
    }
    marks.push(...meanings);
  };
  el.childNodes.forEach((node: ChildNode): void => {
    const text: string = node.textContent ?? '';
    if (node.nodeName === 'SUP') {
      if (text === '2') {
        // This is part of the dialect (A²), rather than an influence.
        base += text;
        return;
      }
      add(interpretSuperscript(text), text);
    } else if (node.nodeName === 'SUB') {
      add(SUBSCRIPTS.get(text), text);
    } else {
      base += text;
    }
  });

  base = base.trim();
  if (base.startsWith('*')) {
    base = base.slice(1);
    // The asterisk changed meaning between the two books.
    marks.push(
      morphologiques
        ? 'classified differently by Crum'
        : 'later corrected by the scribe'
    );
  }
  if (!base) {
    return marks; // This is an orphan subscript.
  }
  const name: string | undefined = KASSER[base];
  if (name === undefined) {
    log.error('Unknown dialect', base, 'in Kasser siglum', el.textContent);
    return marks;
  }
  return [name, ...marks];
}

export const ANY_DIALECT_QUERY: string = css.disjunction(
  ...Object.keys(DIALECTS)
);

/**
 *
 */
export class Manager extends dial.Manager<DIALECT> {
  /**
   *
   */
  public constructor() {
    // Our local-storage variable used to store active Crum dialects is called
    // 'd'.
    super('d');
  }
}
