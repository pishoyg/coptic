import * as str from '../str.js';
import * as dev from '../dev.js';
import * as log from '../logger.js';
import * as cls from './cls.js';

export const IBIDEM = 'ibidem';
const IB = 'ib';
const IB_RE = new RegExp(`^${IB}\\b`, 'i');

/**
 * @param text
 * @returns
 */
export function ib(text: string): boolean {
  return IB_RE.test(text);
}

/**
 * @param classify
 * @returns
 */
export function ibidem(classify = false): HTMLElement {
  const i: HTMLElement = document.createElement('i');
  i.textContent = IBIDEM;
  if (classify) {
    i.classList.add(cls.IBIDEM);
  }
  return i;
}

/**
 * Styled gives an annotation's meaning in running text, per type. Crum
 * italicizes his Latin abbreviations, but not his English ones, so the same
 * letters can stand for a Latin word in italics, and an English one in roman
 * type.
 * A missing type means that, set in that type, the abbreviation is NOT this
 * annotation. We use this to eliminate some false positives.
 * At least one type must be given.
 */
type Styled =
  { italic: string; roman?: string } | { italic?: string; roman: string };

export interface Abbreviation {
  // interpretation is the meaning of the abbreviation in running text, which
  // is to be presented to the user. A string applies whatever the type; a
  // Styled object gives a meaning per type.
  interpretation: string | Styled;
  variants: string[];
  // noCaseVariant indicates that the first letter of this annotation retains
  // the case given below (either lower or upper), and never changes case.
  // If set to true, no case variants will be produced or processed for this
  // annotation.
  // We default to allowing case variants in order to increase our recall, at
  // the risk of reducing precision. Most annotations are safe to produce case
  // variants for, because collisions are unlikely, especially for the longer
  // ones.
  // Shorter abbreviations, however, are riskier because they have a higher
  // chance of colliding with other types of abbreviations.
  //
  // Keep this in mind when setting this field:
  // - If a given annotation is known to have never occurred with case
  //   variation, it should be excluded, because including it would be odd.
  // - If you see this abbreviation with a different case, would you read it as
  //   this annotation? Or could it possibly be something else?
  //
  // As of the time of writing, annotations are the least-priority type of
  // abbreviation. Our algorithm tries to parse a given
  // abbreviation as something else (such as a biblical or a non-biblical
  // reference) before trying to parse it as an annotation. Thus, increasing the
  // precision of annotation parsing is also accomplished by increasing the
  // recall of other (higher-priority) types of abbreviations.
  // #528 and #522 should therefore recover the precision loss resulting from
  // case flexibility.
  noCaseVariant?: boolean;
  // suffix indicates whether this annotation is matched as a Reference
  // suffix. It doesn't govern prefixes and postfixes: `bib.yaml` can use any
  // annotation as one.
  //
  // A string also gives the fix interpretation: the meaning of this
  // abbreviation where it is attached to a reference, as a suffix, prefix, or
  // postfix. The type isn't checked there. Otherwise, the fix interpretation
  // is the interpretation; for a Styled one, the italic meaning, else the
  // roman.
  // We prefer the italic meaning because it is the Latin one (see `Styled`),
  // and what gets attached to a reference is mostly Latin: 'inf' after a
  // reference is 'infra', never 'infinitive' ("BMis 264 inf"). Give a string
  // where that default is wrong: the roman meaning is the right one, or the
  // abbreviation means something else beside a reference ('l' is 'line', not
  // 'legendum'; 'pl' is 'plate', not 'plural').
  // Only a suffix can override its fix interpretation. A prefix, postfix, or
  // verse-position annotation that isn't a suffix gets the default.
  suffix?: true | string;
}

/**
 * Annotation interprets an Abbreviation.
 */
export class Annotation {
  /**
   * @param abb
   */
  public constructor(private readonly abb: Abbreviation) {}

  /**
   * Check that no annotation spells out what it would get anyway (a Styled
   * interpretation that is the same in both types, or a fix interpretation
   * that equals its default), or gives an empty fix interpretation.
   *
   * @param annotations
   */
  public static validate(annotations: Annotation[]): void {
    const styled: string[] = annotations
      .filter(({ abb }: Annotation): boolean => {
        const interpretation: string | Styled = abb.interpretation;
        return (
          typeof interpretation !== 'string' &&
          interpretation.italic === interpretation.roman
        );
      })
      .flatMap(({ abb }: Annotation): string[] => abb.variants);
    log.ensure(!styled.length, 'redundant styled interpretations:', styled);

    const fix: string[] = annotations
      .filter(
        (annot: Annotation): boolean =>
          annot.abb.suffix === annot.defaultFixInterpretation()
      )
      .flatMap(({ abb }: Annotation): string[] => abb.variants);
    log.ensure(!fix.length, 'redundant fix interpretations:', fix);

    const empty: string[] = annotations
      .filter(({ abb }: Annotation): boolean => abb.suffix === '')
      .flatMap(({ abb }: Annotation): string[] => abb.variants);
    log.ensure(!empty.length, 'empty fix interpretations:', empty);
  }

  /**
   * @param italic - Whether the abbreviation is set in italics.
   * @returns The meaning in running text, or undefined if the abbreviation,
   * set in this type, is not this annotation.
   */
  public interpretation(italic: boolean): string | undefined {
    const interpretation: string | Styled = this.abb.interpretation;
    if (typeof interpretation === 'string') {
      return interpretation;
    }
    return italic ? interpretation.italic : interpretation.roman;
  }

  /**
   * @returns The meaning where the abbreviation is attached to a reference.
   */
  public get fixInterpretation(): string {
    return typeof this.abb.suffix === 'string'
      ? this.abb.suffix
      : this.defaultFixInterpretation();
  }

  /**
   * @returns The fix interpretation, in the absence of an explicit one. See
   * `Abbreviation.suffix` for why italic wins.
   */
  private defaultFixInterpretation(): string {
    return this.interpretation(true) ?? this.interpretation(false)!;
  }

  /**
   * @returns Whether the annotation can occur as a Reference suffix.
   */
  public get suffix(): boolean {
    return this.abb.suffix !== undefined;
  }
}

// NOTE: We choose to use English, rather than Latin, names of tenses (perfect,
// future, etc. instead of perfectum, futurum, etc.) However, for abbreviations
// of Latin terms, we have to use the Latin term.
//
// NOTE:
// Crum also had the following entry in his list of abbreviations:
//     ( ) = Coptic letter inserted by editor, except in headings, where they
//     indicate variants or hypothetical forms.
// However, parentheses are not reflect in our list of annotations, due to the
// fact that they have different meaning based on whether they occur in the
// headings or elsewhere in the text, which is hard to discern by the parser. It
// would otherwise be confusing to show users the full definition.
//
// TODO: (#0) Consider populating common double annotations, such as:
// - poss pron: possessive pronoun
// - vbal pref: verbal prefix
// - nn m: masculine noun
// - etc.
// Currently, they show separately, but the user experience would be slightly
// better if we were to combine them. I am, however, hesitant to do it, because
// I am apprehensive about gradually building the list. I want to have an
// all-or-none approach, where either all double annotations are supported or
// none is.
const DATA: Abbreviation[] = [
  // SECTION 1: ABBREVIATIONS LISTED IN CRUM'S LIST OF ABBREVIATIONS.
  { interpretation: 'accusative', variants: ['acc', 'accus'] },
  { interpretation: 'adjective', variants: ['adj'] },
  { interpretation: 'adjectives', variants: ['adjs'] },
  { interpretation: 'Arabic', variants: ['ar', 'arab'], suffix: true },
  // NOTE: 'art' is a common source of false positives, as it occasionally
  // refers to the copula (as in 'thou art' or 'art thou?').
  { interpretation: 'article', variants: ['art'] },
  {
    interpretation: { roman: 'constructed with (of verbs)' },
    variants: ['c'],
    noCaseVariant: true,
  },
  { interpretation: 'causative verb', variants: ['caus'] },
  { interpretation: 'cited, quoted in following place', variants: ['cit'] },
  { interpretation: 'delere', variants: ['dele'] },
  { interpretation: 'demotic', variants: ['dem'] },
  {
    // NOTE: 'diff' is a source of rare false positives, as it sometimes simply
    // means 'different'.
    interpretation: 'different reading, not useful for comparison',
    variants: ['diff'],
  },
  {
    // NOTE: 'do' is a source of (surprisingly rare) false positives, as it can
    // also represent the verb.
    interpretation: 'ditto, same as last word cited in this dialect',
    variants: ['do'],
    noCaseVariant: true,
  },
  { interpretation: 'especially', variants: ['esp'] },
  {
    interpretation: { roman: 'feminine' },
    variants: ['f', 'Fem'],
    noCaseVariant: true,
  },
  { interpretation: 'folio', variants: ['fol'], suffix: true },
  // NOTE: 'Gen' with a capital G stands for 'Genesis'. It has never been
  // encountered as an abbreviation for 'Genitive'.
  { interpretation: 'genitive', variants: ['gen'], noCaseVariant: true },
  { interpretation: 'Greek', variants: ['Gk'], noCaseVariant: true },
  { interpretation: 'geographical', variants: ['geogr'], noCaseVariant: true },
  // NOTE: In running text, an italic 'inf' is 'infra', and a roman one is
  // 'infinitive' ("dat & inf", 651a). On the suffix path, where styling isn't
  // checked, 'inf' is always 'infra' ("BMis 264 inf").
  // 'infra' spelled out is its own entry: unlike 'inf', it can't be
  // 'infinitive', whatever its type.
  {
    interpretation: { italic: 'infra', roman: 'infinitive' },
    variants: ['inf'],
    suffix: true,
  },
  {
    interpretation: 'infra',
    variants: ['infra'],
    suffix: true,
  },
  { interpretation: 'interjection', variants: ['interj'] },
  { interpretation: 'interrogative', variants: ['interrog'] },
  {
    interpretation:
      'intransitive (i.e. verb without immediate object, or one constructed with prep. ⲉ-)',
    variants: ['intr'],
  },
  {
    interpretation: { italic: 'legendum' },
    variants: ['l'],
    suffix: 'line',
  },
  { interpretation: 'literally', variants: ['lit'] },
  {
    interpretation: { roman: 'masculine' },
    variants: ['m'],
    noCaseVariant: true,
  },
  // NOTE: 'ⲛ̅ⲉ̅' doesn't work, for two reasons:
  // - The text doesn't use the same encoding for the horizontal bar as the one
  //   used here.
  // - This usually occurs in the middle of a word, while the annotation regex
  //   prevents mid-word matches.
  {
    interpretation: 'ⲛⲟⲩⲧⲉ',
    variants: ['ⲛ̅ⲉ̅'],
    noCaseVariant: true,
  },
  { interpretation: 'noun', variants: ['nn'], noCaseVariant: true },
  { interpretation: 'nouns', variants: ['nns'], noCaseVariant: true },
  { interpretation: 'object', variants: ['obj'] },
  { interpretation: 'omits, omitted', variants: ['om'] },
  { interpretation: 'as opposed to, contrasted with', variants: ['opp'] },
  { interpretation: 'ostracon', variants: ['Ostr'], suffix: true },
  { interpretation: 'parallel word or phrase', variants: ['paral'] },
  // NOTE: In running text, only an italic 'pass' is 'passim'. A roman one is
  // the verb 'pass' ("may we pass night", 572b), or 'passive', which is
  // labeled by hand ("Lu 10 15 S pass", 78b). Crum does print a roman
  // 'passim' too, in "bible pass" (8b, 110a), also labeled by hand. On the
  // suffix path, where styling isn't checked, 'pass' is always 'passim' ("J
  // pass").
  { interpretation: { italic: 'passim' }, variants: ['pass'], suffix: true },
  { interpretation: 'conjunctive participle', variants: ['p c'] },
  {
    interpretation: 'plural',
    variants: ['pl'],
    suffix: 'plate',
  },
  // 'pll' is definitely 'plates'.
  { interpretation: 'plates', variants: ['pll'], suffix: true },
  // Crum has "possessive pronoun" for "poss", but "possessive" is suitable. See
  // examples: https://remnqymi.com/crum/?query=poss&full=true&wiki=true.
  { interpretation: 'possessive', variants: ['poss'] },
  { interpretation: 'prefix', variants: ['pref'] },
  { interpretation: 'preposition', variants: ['prep'] },
  { interpretation: 'present tense, thus: 1 pres, 2 pres', variants: ['pres'] },
  { interpretation: 'privative', variants: ['privat'] },
  { interpretation: 'probably', variants: ['prob'] },
  { interpretation: 'pronominal', variants: ['pronom'] },
  { interpretation: 'pronoun', variants: ['pron'] },
  { interpretation: 'pronouns', variants: ['pronns'] },
  {
    interpretation: 'qualitative of verb; also indicated by †',
    variants: ['qual'],
  },
  { interpretation: 'reflexive use', variants: ['refl', 'reflex'] },
  { interpretation: 'relative', variants: ['rel', 'relat'] },
  { interpretation: 'sub fine', variants: ['s f'], suffix: true },
  { interpretation: 'singular', variants: ['sg'] },
  {
    interpretation: 'similar in use or in meaning to the last quoted instance',
    variants: ['sim'],
  },
  { interpretation: 'suffix', variants: ['suff'] },
  { interpretation: 'transitive', variants: ['tr'] },
  { interpretation: { italic: 'vide' }, variants: ['v', 'vid'] },
  { interpretation: 'variant, in same dialect', variants: ['var'] },
  { interpretation: 'verb', variants: ['vb'] },
  // NOTE: '†' is currently broken, for two reasons:
  // - It's usually part of <span class="coptic"> tags, which are excluded.
  // - This usually occurs right after a word, while the annotation regex uses a
  //   negative lookbehind to prevent such matches.
  { interpretation: 'qualitative', variants: ['†'] },
  // NOTE: The question mark is a very common annotation, but it also occurs as
  // a punctuation mark.
  { interpretation: 'perhaps, possibly', variants: ['?', '??', '(?)'] },

  // SECTION 2: ABBREVIATIONS WE CHOOSE TO INCLUDE TO AID INTELLIGIBILITY.
  // N.B. For a few Latin abbreviations (e.g. penes, contra, etc.) the full form
  // is always used, but we still add a tooltip for completion.
  { interpretation: 'first', variants: ['1st'] },
  { interpretation: 'second', variants: ['2d', '2nd'] },
  { interpretation: 'third', variants: ['3d', '3rd'] },

  { interpretation: 'second person feminine', variants: ['2 f'] },

  { interpretation: 'first person', variants: ['1st pers'] },
  { interpretation: 'second person', variants: ['2d pers'] },
  { interpretation: 'third person', variants: ['3d pers'] },
  { interpretation: 'first person singular', variants: ['1 sg', '1st sg'] },
  { interpretation: 'second person singular', variants: ['2 sg', '2d sg'] },
  { interpretation: 'third person singular', variants: ['3 sg', '3d sg'] },
  { interpretation: 'first person plural', variants: ['1 pl', '1st pl'] },
  { interpretation: 'second person plural', variants: ['2 pl', '2d pl'] },
  { interpretation: 'third person plural', variants: ['3 pl', '3d pl'] },

  { interpretation: 'first perfect', variants: ['1 perf', '1st perf'] },
  { interpretation: 'first present', variants: ['1 pres', '1st pres'] },
  { interpretation: 'first future', variants: ['1 fut', '1st fut'] },

  { interpretation: 'second perfect', variants: ['2 perf', '2d perf'] },
  { interpretation: 'second present', variants: ['2 pres', '2d pres'] },
  { interpretation: 'second future', variants: ['2 fut', '2d fut'] },

  { interpretation: 'third future', variants: ['3 fut'] },

  { interpretation: 'et cetera', variants: ['&c'] },
  { interpretation: 'abbreviated', variants: ['abbrev'], noCaseVariant: true },
  {
    interpretation: 'Addenda',
    variants: ['Ad', 'Add'],
    noCaseVariant: true,
    suffix: true,
  },
  { interpretation: 'ad locum', variants: ['ad loc'], suffix: true },
  { interpretation: 'alchemical', variants: ['alchem'] },
  { interpretation: 'Appendix', variants: ['App', 'Append'], suffix: true },
  { interpretation: 'absolute', variants: ['absol'] },
  { interpretation: 'according to', variants: ['acc to', 'acc. to'] },
  { interpretation: 'Anno Domini', variants: ['AD'], noCaseVariant: true },
  { interpretation: 'adverb, adverbial', variants: ['adv', 'advb'] },
  { interpretation: 'aorist', variants: ['aor'] },
  { interpretation: 'approximate', variants: ['approx', 'approxim'] },
  { interpretation: 'arithmetic', variants: ['arithm'] },
  { interpretation: 'astronomical', variants: ['astron'] },
  { interpretation: 'auxiliary', variants: ['auxil'] },
  { interpretation: 'biblical', variants: ['bibl'] },
  { interpretation: 'bis', variants: ['bis'] },
  { interpretation: 'catalogue', variants: ['catal'] },
  { interpretation: 'century', variants: ['cent'] },
  { interpretation: 'circa', variants: ['ca'] },
  { interpretation: 'codex', variants: ['cod'], suffix: true },
  {
    interpretation: 'column',
    variants: ['col'],
    suffix: true,
    noCaseVariant: true,
  },
  { interpretation: 'condition, conditional', variants: ['condit'] },
  { interpretation: 'conjunctive', variants: ['conj', 'conjunct'] },
  { interpretation: 'constructive', variants: ['constr', 'construct'] },
  { interpretation: 'confer', variants: ['cf'] },
  { interpretation: 'contra', variants: ['contra'] },
  {
    interpretation: 'Coptic',
    variants: ['Copt'],
    noCaseVariant: true,
    suffix: true,
  },
  { interpretation: 'corrected', variants: ['corr'] },
  { interpretation: 'dative', variants: ['dat'] },
  { interpretation: 'dativus commodi', variants: ['dat commodi'] },
  { interpretation: 'definite', variants: ['def', 'defin'] },
  { interpretation: 'demonstrative', variants: ['demonstr', 'demonst'] },
  { interpretation: 'determination', variants: ['determ', 'determin'] },
  { interpretation: 'diminutive', variants: ['dimin'] },
  { interpretation: 'doxology', variants: ['doxol'] },
  { interpretation: 'duplicate', variants: ['duplic', 'dupl'] },
  {
    // NOTE: This annotation is a source of false positives.
    interpretation: { roman: 'East' },
    variants: ['E'],
    noCaseVariant: true,
  },
  { interpretation: 'exempli gratia', variants: ['e g'] },
  { interpretation: 'exemplorum gratia', variants: ['ee g', 'e gg'] },
  { interpretation: 'edited / edition', variants: ['ed'], suffix: true },
  { interpretation: 'ethical dative', variants: ['ethic dat', 'ethic dative'] },
  { interpretation: 'Ethiopic', variants: ['Ethiop'] },
  { interpretation: 'equivalent', variants: ['equiv'] },
  { interpretation: 'etymology', variants: ['etymol'] },
  { interpretation: 'excluding', variants: ['exc'] },
  { interpretation: 'explanation', variants: ['expl'] },
  { interpretation: 'figurative', variants: ['figur'] },
  {
    interpretation: 'and the following (pages / verses)',
    variants: ['ff'],
    noCaseVariant: true,
    suffix: true,
  },
  {
    interpretation: 'fragment',
    variants: ['frag', 'fragm', 'fr', 'fragt'],
    suffix: true,
  },
  { interpretation: 'future', variants: ['fut'] },
  { interpretation: 'Hebrew', variants: ['Heb', 'Hebr'], noCaseVariant: true },
  {
    interpretation: 'Holy Ghost',
    variants: ['HGhost', 'H. Ghost'],
    noCaseVariant: true,
  },
  {
    interpretation: 'Holy Spirit',
    variants: ['Holy Sp.'],
    noCaseVariant: true,
  },
  { interpretation: 'hieroglyphic', variants: ['hierogl'] },
  { interpretation: IBIDEM, variants: [IB] },
  { interpretation: 'id est', variants: ['i e'] },
  { interpretation: 'idem quod', variants: ['i q'] },
  { interpretation: 'imperative', variants: ['imper', 'imperat'] },
  { interpretation: 'impersonal', variants: ['impers'] },
  { interpretation: 'imperfect', variants: ['impf', 'imperf'] },
  { interpretation: 'improbable', variants: ['improb'] },
  { interpretation: 'inscription', variants: ['inscr'], suffix: true },
  { interpretation: 'instrumental', variants: ['instr'] },
  { interpretation: 'interpretation', variants: ['interpr', 'interpret'] },
  { interpretation: 'in loco', variants: ['in loc'], suffix: true },
  { interpretation: 'indeclinable', variants: ['indecl'] },
  { interpretation: 'indefinite', variants: ['indef'] },
  { interpretation: 'infinitive', variants: ['infin'] },
  // NOTE: An italic 'init' is 'initio', and a roman one is 'initial' ("as
  // init", 90a).
  {
    interpretation: { italic: 'initio', roman: 'initial' },
    variants: ['init'],
  },
  { interpretation: 'inventory', variants: ['inv', 'invent'], suffix: true },
  { interpretation: 'loco citato', variants: ['l c'], suffix: true },
  {
    interpretation: 'locis citatis',
    variants: ['ll cc', 'll c', 'llc'],
    suffix: true,
  },
  { interpretation: 'Lectionary', variants: ['Lect'], noCaseVariant: true },
  { interpretation: 'loquitur', variants: ['loq'] },
  { interpretation: 'liturgical', variants: ['liturg'] },
  { interpretation: 'Septuagint', variants: ['LXX'], noCaseVariant: true },
  { interpretation: 'Latin', variants: ['Lat'], noCaseVariant: true },
  { interpretation: 'martyrdom', variants: ['Mart'], noCaseVariant: true },
  {
    interpretation: 'manuscript',
    variants: ['MS'],
    noCaseVariant: true,
    suffix: true,
  },
  {
    interpretation: 'manuscripts',
    variants: ['MSS'],
    noCaseVariant: true,
    suffix: true,
  },
  { interpretation: 'metaphor', variants: ['metaph'] },
  { interpretation: 'mistranslation', variants: ['mistransl'] },
  { interpretation: 'misunderstood', variants: ['misunderst'] },
  { interpretation: 'monastery', variants: ['monast'] },
  { interpretation: 'New Testament', variants: ['NTest'], noCaseVariant: true },
  {
    // NOTE: This annotation is a source of false positives.
    interpretation: { roman: 'North' },
    variants: ['N'],
    noCaseVariant: true,
  },
  {
    // NOTE: This annotation is most commonly used in suffixes. It generally
    // refers to a foot(n)ote, and annotating it as 'note' is mostly correct.
    // But we haven't verified this assumption on every citation, so we omit it
    // from suffix annotations to avoid false positives. Users should be able to
    // figure it out.
    interpretation: { roman: 'note' },
    variants: ['n'],
    noCaseVariant: true,
  },
  { interpretation: 'negative', variants: ['neg'] },
  { interpretation: 'neuter', variants: ['neut'] },
  { interpretation: 'nominal', variants: ['nom'] },
  { interpretation: 'nomen nescio', variants: ['NN'], noCaseVariant: true },
  // NOTE: While we add an annotation for 'nos', we exclude 'no' because it
  // would introduce too many false positives!
  {
    interpretation: 'numbers',
    variants: ['nos'],
    noCaseVariant: true,
    suffix: true,
  },
  { interpretation: 'Old Testament', variants: ['OTest'], noCaseVariant: true },
  { interpretation: 'olim penes', variants: ['olim penes'] },
  { interpretation: 'optative', variants: ['optat'] },
  // NOTE: 'P' is also a reference variant.
  { interpretation: 'Papyrus', variants: ['P'], noCaseVariant: true },
  { interpretation: 'papyrus', variants: ['pap'], suffix: true },
  {
    interpretation: 'page',
    variants: ['p'],
    noCaseVariant: true,
    suffix: true,
  },
  // NOTE: 'part' is occasionally used as a variant for participle, but it's
  // omitted as it would otherwise produce too many false positives.
  { interpretation: 'participle', variants: ['particip', 'partic'] },
  { interpretation: 'penultimate', variants: ['penult'], suffix: true },
  { interpretation: 'penes', variants: ['penes'] },
  { interpretation: 'perfect', variants: ['perf', 'pf'] },
  {
    interpretation: 'personal pronoun',
    variants: ['pers pron'],
    noCaseVariant: true,
  },
  { interpretation: 'Persian', variants: ['Pers'], noCaseVariant: true },
  { interpretation: 'photo', variants: ['phot'], noCaseVariant: true },
  { interpretation: 'pluperfect', variants: ['pluperf', 'plupf'] },
  // Encountered once (as of the time of writing).
  { interpretation: 'postpositive', variants: ['post-posit'] },
  { interpretation: 'possessive', variants: ['possess'] },
  { interpretation: 'pages', variants: ['pp'], suffix: true },
  { interpretation: 'predicate', variants: ['predic'] },
  { interpretation: 'prepositions', variants: ['preps'] },
  // Encountered once (as of the time of writing).
  { interpretation: 'prepositional', variants: ['prepos', 'preposit'] },
  { interpretation: 'preterite', variants: ['preter'] },
  { interpretation: 'prologue', variants: ['prol'], suffix: true },
  { interpretation: 'quid ?', variants: ['quid ?'] },
  { interpretation: 'quod vide', variants: ['q v'] },
  { interpretation: 'quae vide', variants: ['qq v'] },
  // Encountered once (as of the time of writing).
  { interpretation: 'radical', variants: ['rad'] },
  {
    interpretation: 'recto folio',
    variants: ['ro'],
    noCaseVariant: true,
    suffix: true,
  },
  { interpretation: 'reference', variants: ['ref'] },
  { interpretation: 'references', variants: ['reff'] },
  {
    // NOTE: This annotation is a source of false positives.
    interpretation: { roman: 'South' },
    variants: ['S'],
    noCaseVariant: true,
  },
  { interpretation: 'spiritus asper', variants: ['sp asp'] },
  { interpretation: 'sub voce', variants: ['s v'], suffix: true },
  { interpretation: 'subjunctive', variants: ['subjunct'] },
  { interpretation: 'substantive', variants: ['substant'] },
  { interpretation: 'sic erat scriptum', variants: ['sic'] },
  { interpretation: 'sic scriptum in manuscripto', variants: ['sic MS'] },
  { interpretation: 'sic scriptum in manuscriptis', variants: ['sic MSS'] },
  { interpretation: 'sic lege', variants: ['sic l'] },
  {
    interpretation: 'Sitzungsberichte',
    variants: ['Sitz'],
    noCaseVariant: true,
  },
  { interpretation: 'scilicet', variants: ['sc'] },
  { interpretation: 'status constructus', variants: ['st const'] },
  { interpretation: 'status pronominalis', variants: ['st pron'] },
  { interpretation: 'Saint', variants: ['St'], noCaseVariant: true },
  { interpretation: 'subject', variants: ['subj'] },
  {
    interpretation: 'subscriptio',
    variants: ['subscr'],
    noCaseVariant: true,
    suffix: true,
  },
  // Encountered once (as of the time of writing).
  { interpretation: 'subordinate', variants: ['subord'] },
  { interpretation: 'superlative', variants: ['superlat'] },
  { interpretation: 'supra', variants: ['sup', 'supra'], suffix: true },
  // Encountered once (as of the time of writing).
  { interpretation: 'Syriac', variants: ['syr'] },
  { interpretation: 'tabula', variants: ['tab'], suffix: true },
  // "Tafel" is German for "Table". It's used as a suffix to German references.
  {
    interpretation: 'Tafel',
    variants: ['Taf'],
    suffix: true,
    noCaseVariant: true,
  },
  { interpretation: 'ter', variants: ['ter'], noCaseVariant: true },
  {
    interpretation: 'titulus',
    variants: ['tit'],
    noCaseVariant: true,
    suffix: true,
  },
  { interpretation: 'translation, translated', variants: ['transl'] },
  { interpretation: 'variants', variants: ['varr', 'vars'] },
  { interpretation: 'ultimo', variants: ['ult'], suffix: true },
  { interpretation: 'uncatalogued', variants: ['uncatal'], suffix: true },
  { interpretation: 'unpublished', variants: ['unpubl'], suffix: true },
  { interpretation: 'ut supra', variants: ['ut sup'] },
  { interpretation: 'verbal', variants: ['vbal'] },
  { interpretation: 'verbs', variants: ['vbs'] },
  { interpretation: 'videlicet', variants: ['viz'] },
  { interpretation: 'verso folio', variants: ['vo'], suffix: true },
  {
    // NOTE: This annotation is a source of false positives.
    interpretation: { roman: 'West' },
    variants: ['W'],
    noCaseVariant: true,
  },
];

/**
 *
 * @param abb
 */
function* variants(abb: Abbreviation): Generator<string> {
  for (const key of abb.variants) {
    yield key;
    if (abb.noCaseVariant) {
      continue;
    }
    const variant: string = str.toggleCase(key.charAt(0)) + key.slice(1);
    if (variant === key) {
      // This key doesn't start with a letter that has cases.
      continue;
    }
    yield variant;
  }
}

export const MAPPING: Record<string, Annotation> = {};
DATA.forEach((abb: Abbreviation): void => {
  const ann: Annotation = new Annotation(abb);
  Array.from(variants(abb)).forEach((variant: string) => {
    log.ensure(
      !(variant in MAPPING),
      'duplicate annotation abbreviations:',
      variant
    );
    MAPPING[variant] = ann;
  });
});

dev.play((): void => {
  // MAPPING holds one entry per variant, so we deduplicate the annotations.
  Annotation.validate([...new Set(Object.values(MAPPING))]);
});
