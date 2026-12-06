import * as str from '../str.js';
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

export interface Abbreviation {
  // fullForm defines the full-form of the abbreviation, which is to be
  // presented to the user.
  fullForm: string;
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
  // italic is used to eliminate some false positives. An annotation
  // marked with this field must be set in italics (an <i> element).
  // NOTE: This is only honoured where annotations are matched in running
  // text. It is intentionally ignored on the suffix path.
  italic?: boolean;
  // roman is used to eliminate some false positives. An annotation
  // marked with this field can't be set in italics.
  // NOTE: Like italic, this is only honoured where annotations are matched in
  // running text.
  roman?: boolean;
  // romanFullForm is the full form of this abbreviation where it is NOT set in
  // italics. Crum italicizes his Latin abbreviations, but not his
  // English ones, so the same letters can stand for a Latin word in italics,
  // and an English one in roman type.
  // NOTE: Like italic, this is only honoured where annotations are matched in
  // running text.
  romanFullForm?: string;
  // suffix indicates whether this annotation can occur as a Reference suffix.
  suffix?: boolean;
  // fixFullForm is the full form of this abbreviation when it occurs on a
  // suffix, postfix, or prefix.
  fixFullForm?: string;
}

export interface Annotation {
  fullForm: string;
  fixFullForm: string | undefined;
  italic: boolean | undefined;
  roman: boolean | undefined;
  romanFullForm: string | undefined;
  suffix: boolean | undefined;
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
export const DATA: Abbreviation[] = [
  // SECTION 1: ABBREVIATIONS LISTED IN CRUM'S LIST OF ABBREVIATIONS.
  { fullForm: 'accusative', variants: ['acc', 'accus'] },
  { fullForm: 'adjective', variants: ['adj'] },
  { fullForm: 'Arabic', variants: ['ar', 'arab'], suffix: true },
  // NOTE: 'art' is a common source of false positives, as it occasionally
  // refers to the copula (as in 'thou art' or 'art thou?').
  { fullForm: 'article', variants: ['art'] },
  {
    fullForm: 'constructed with (of verbs)',
    variants: ['c'],
    noCaseVariant: true,
    roman: true,
  },
  { fullForm: 'causative verb', variants: ['caus'] },
  { fullForm: 'cited, quoted in following place', variants: ['cit'] },
  { fullForm: 'delere', variants: ['dele'] },
  { fullForm: 'demotic', variants: ['dem'] },
  {
    // NOTE: 'diff' is a source of rare false positives, as it sometimes simply
    // means 'different'.
    fullForm: 'different reading, not useful for comparison',
    variants: ['diff'],
  },
  {
    // NOTE: 'do' is a source of (surprisingly rare) false positives, as it can
    // also represent the verb.
    fullForm: 'ditto, same as last word cited in this dialect',
    variants: ['do'],
    noCaseVariant: true,
  },
  { fullForm: 'especially', variants: ['esp'] },
  {
    fullForm: 'feminine',
    variants: ['f', 'Fem'],
    noCaseVariant: true,
    roman: true,
  },
  { fullForm: 'folio', variants: ['fol'], suffix: true },
  // NOTE: 'Gen' with a capital G stands for 'Genesis'. It has never been
  // encountered as an abbreviation for 'Genitive'.
  { fullForm: 'genitive', variants: ['gen'], noCaseVariant: true },
  { fullForm: 'Greek', variants: ['Gk'], noCaseVariant: true },
  { fullForm: 'geographical', variants: ['geogr'], noCaseVariant: true },
  // NOTE: In running text, an italic 'inf' is 'infra', and a roman one is
  // 'infinitive' ("dat & inf", 651a). On the suffix path, where styling isn't
  // checked, 'inf' is always 'infra' ("BMis 264 inf").
  // 'infra' spelled out is its own entry: unlike 'inf', it can't be
  // 'infinitive', whatever its type.
  {
    fullForm: 'infra',
    variants: ['inf'],
    suffix: true,
    romanFullForm: 'infinitive',
  },
  {
    fullForm: 'infra',
    variants: ['infra'],
    suffix: true,
  },
  { fullForm: 'interjection', variants: ['interj'] },
  { fullForm: 'interrogative', variants: ['interrog'] },
  {
    fullForm:
      'intransitive (i.e. verb without immediate object, or one constructed with prep. ⲉ-)',
    variants: ['intr'],
  },
  {
    fullForm: 'legendum',
    variants: ['l'],
    suffix: true,
    fixFullForm: 'line',
    italic: true,
  },
  { fullForm: 'literally', variants: ['lit'] },
  {
    fullForm: 'masculine',
    variants: ['m'],
    noCaseVariant: true,
    roman: true,
  },
  // NOTE: 'ⲛ̅ⲉ̅' doesn't work, for two reasons:
  // - The text doesn't use the same encoding for the horizontal bar as the one
  //   used here.
  // - This usually occurs in the middle of a word, while the annotation regex
  //   prevents mid-word matches.
  {
    fullForm: 'ⲛⲟⲩⲧⲉ',
    variants: ['ⲛ̅ⲉ̅'],
    noCaseVariant: true,
  },
  { fullForm: 'noun', variants: ['nn'], noCaseVariant: true },
  { fullForm: 'object', variants: ['obj'] },
  { fullForm: 'omits, omitted', variants: ['om'] },
  { fullForm: 'as opposed to, contrasted with', variants: ['opp'] },
  { fullForm: 'ostracon', variants: ['Ostr'], suffix: true },
  { fullForm: 'parallel word or phrase', variants: ['paral'] },
  // NOTE: In running text, only an italic 'pass' is 'passim'. A roman one is
  // the verb 'pass' ("may we pass night", 572b), or 'passive', which is
  // labeled by hand ("Lu 10 15 S pass", 78b). Crum does print a roman
  // 'passim' too, in "bible pass" (8b, 110a), also labeled by hand. On the
  // suffix path, where styling isn't checked, 'pass' is always 'passim' ("J
  // pass").
  { fullForm: 'passim', variants: ['pass'], suffix: true, italic: true },
  { fullForm: 'conjunctive participle', variants: ['p c'] },
  {
    fullForm: 'plural',
    variants: ['pl'],
    suffix: true,
    fixFullForm: 'plate',
  },
  // 'pll' is definitely 'plates'.
  { fullForm: 'plates', variants: ['pll'], suffix: true },
  // Crum has "possessive pronoun" for "poss", but "possessive" is suitable. See
  // examples: https://remnqymi.com/crum/?query=poss&full=true&wiki=true.
  { fullForm: 'possessive', variants: ['poss'] },
  { fullForm: 'prefix', variants: ['pref'] },
  { fullForm: 'preposition', variants: ['prep'] },
  { fullForm: 'present tense, thus: 1 pres, 2 pres', variants: ['pres'] },
  { fullForm: 'privative', variants: ['privat'] },
  { fullForm: 'probably', variants: ['prob'] },
  { fullForm: 'pronominal', variants: ['pronom'] },
  { fullForm: 'pronoun', variants: ['pron'] },
  { fullForm: 'qualitative of verb; also indicated by †', variants: ['qual'] },
  { fullForm: 'reflexive use', variants: ['refl', 'reflex'] },
  { fullForm: 'relative', variants: ['rel', 'relat'] },
  { fullForm: 'sub fine', variants: ['s f'], suffix: true },
  { fullForm: 'singular', variants: ['sg'] },
  {
    fullForm: 'similar in use or in meaning to the last quoted instance',
    variants: ['sim'],
  },
  { fullForm: 'suffix', variants: ['suff'] },
  { fullForm: 'transitive', variants: ['tr'] },
  { fullForm: 'vide', variants: ['v', 'vid'], italic: true },
  { fullForm: 'variant, in same dialect', variants: ['var'] },
  { fullForm: 'verb', variants: ['vb'] },
  // NOTE: '†' is currently broken, for two reasons:
  // - It's usually part of <span class="coptic"> tags, which are excluded.
  // - This usually occurs right after a word, while the annotation regex uses a
  //   negative lookbehind to prevent such matches.
  { fullForm: 'qualitative', variants: ['†'] },
  // NOTE: The question mark is a very common annotation, but it also occurs as
  // a punctuation mark.
  { fullForm: 'perhaps, possibly', variants: ['?', '??', '(?)'] },

  // SECTION 2: ABBREVIATIONS WE CHOOSE TO INCLUDE TO AID INTELLIGIBILITY.
  // N.B. For a few Latin abbreviations (e.g. penes, contra, etc.) the full form
  // is always used, but we still add a tooltip for completion.
  { fullForm: 'first', variants: ['1st'] },
  { fullForm: 'second', variants: ['2d', '2nd'] },
  { fullForm: 'third', variants: ['3d', '3rd'] },

  { fullForm: 'second person feminine', variants: ['2 f'] },

  { fullForm: 'first person', variants: ['1st pers'] },
  { fullForm: 'second person', variants: ['2d pers'] },
  { fullForm: 'third person', variants: ['3d pers'] },
  { fullForm: 'first person singular', variants: ['1 sg', '1st sg'] },
  { fullForm: 'second person singular', variants: ['2 sg', '2d sg'] },
  { fullForm: 'third person singular', variants: ['3 sg', '3d sg'] },
  { fullForm: 'first person plural', variants: ['1 pl', '1st pl'] },
  { fullForm: 'second person plural', variants: ['2 pl', '2d pl'] },
  { fullForm: 'third person plural', variants: ['3 pl', '3d pl'] },

  { fullForm: 'first perfect', variants: ['1 perf', '1st perf'] },
  { fullForm: 'first present', variants: ['1 pres', '1st pres'] },
  { fullForm: 'first future', variants: ['1 fut', '1st fut'] },

  { fullForm: 'second perfect', variants: ['2 perf', '2d perf'] },
  { fullForm: 'second present', variants: ['2 pres', '2d pres'] },
  { fullForm: 'second future', variants: ['2 fut', '2d fut'] },

  { fullForm: 'third future', variants: ['3 fut'] },

  { fullForm: 'et cetera', variants: ['&c'] },
  { fullForm: 'abbreviated', variants: ['abbrev'], noCaseVariant: true },
  {
    fullForm: 'Addenda',
    variants: ['Ad', 'Add'],
    noCaseVariant: true,
    suffix: true,
  },
  { fullForm: 'ad locum', variants: ['ad loc'], suffix: true },
  { fullForm: 'alchemical', variants: ['alchem'] },
  { fullForm: 'Appendix', variants: ['App', 'Append'], suffix: true },
  { fullForm: 'absolute', variants: ['absol'] },
  { fullForm: 'according to', variants: ['acc to', 'acc. to'] },
  { fullForm: 'Anno Domini', variants: ['AD'], noCaseVariant: true },
  { fullForm: 'adverb, adverbial', variants: ['adv', 'advb'] },
  { fullForm: 'aorist', variants: ['aor'] },
  { fullForm: 'approximate', variants: ['approx', 'approxim'] },
  { fullForm: 'arithmetic', variants: ['arithm'] },
  { fullForm: 'astronomical', variants: ['astron'] },
  { fullForm: 'auxiliary', variants: ['auxil'] },
  { fullForm: 'biblical', variants: ['bibl'] },
  { fullForm: 'bis', variants: ['bis'] },
  { fullForm: 'catalogue', variants: ['catal'] },
  { fullForm: 'century', variants: ['cent'] },
  { fullForm: 'circa', variants: ['ca'] },
  { fullForm: 'codex', variants: ['cod'], suffix: true },
  { fullForm: 'column', variants: ['col'], suffix: true, noCaseVariant: true },
  { fullForm: 'condition, conditional', variants: ['condit'] },
  { fullForm: 'conjunctive', variants: ['conj', 'conjunct'] },
  { fullForm: 'constructive', variants: ['constr', 'construct'] },
  { fullForm: 'confer', variants: ['cf'] },
  { fullForm: 'contra', variants: ['contra'] },
  { fullForm: 'Coptic', variants: ['Copt'], noCaseVariant: true, suffix: true },
  { fullForm: 'dative', variants: ['dat'] },
  { fullForm: 'dativus commodi', variants: ['dat commodi'] },
  { fullForm: 'definite', variants: ['def', 'defin'] },
  { fullForm: 'demonstrative', variants: ['demonstr', 'demonst'] },
  { fullForm: 'determination', variants: ['determ', 'determin'] },
  { fullForm: 'diminutive', variants: ['dimin'] },
  { fullForm: 'doxology', variants: ['doxol'] },
  { fullForm: 'duplicate', variants: ['duplic', 'dupl'] },
  {
    // NOTE: This annotation is a source of false positives.
    fullForm: 'East',
    variants: ['E'],
    noCaseVariant: true,
    roman: true,
  },
  { fullForm: 'exempli gratia', variants: ['e g'] },
  { fullForm: 'exemplorum gratia', variants: ['ee g', 'e gg'] },
  { fullForm: 'edited / edition', variants: ['ed'], suffix: true },
  { fullForm: 'ethical dative', variants: ['ethic dat', 'ethic dative'] },
  { fullForm: 'Ethiopic', variants: ['Ethiop'] },
  { fullForm: 'equivalent', variants: ['equiv'] },
  { fullForm: 'etymology', variants: ['etymol'] },
  { fullForm: 'excluding', variants: ['exc'] },
  { fullForm: 'explanation', variants: ['expl'] },
  { fullForm: 'figurative', variants: ['figur'] },
  {
    fullForm: 'and the following (pages / verses)',
    variants: ['ff'],
    noCaseVariant: true,
    suffix: true,
  },
  {
    fullForm: 'fragment',
    variants: ['frag', 'fragm', 'fr', 'fragt'],
    suffix: true,
  },
  { fullForm: 'future', variants: ['fut'] },
  { fullForm: 'Hebrew', variants: ['Heb', 'Hebr'], noCaseVariant: true },
  {
    fullForm: 'Holy Ghost',
    variants: ['HGhost', 'H. Ghost'],
    noCaseVariant: true,
  },
  {
    fullForm: 'Holy Spirit',
    variants: ['Holy Sp.'],
    noCaseVariant: true,
  },
  { fullForm: 'hieroglyphic', variants: ['hierogl'] },
  { fullForm: IBIDEM, variants: [IB] },
  { fullForm: 'id est', variants: ['i e'] },
  { fullForm: 'idem quod', variants: ['i q'] },
  { fullForm: 'imperative', variants: ['imper', 'imperat'] },
  { fullForm: 'impersonal', variants: ['impers'] },
  { fullForm: 'imperfect', variants: ['impf', 'imperf'] },
  { fullForm: 'improbable', variants: ['improb'] },
  { fullForm: 'inscription', variants: ['inscr'], suffix: true },
  { fullForm: 'instrumental', variants: ['instr'] },
  { fullForm: 'interpretation', variants: ['interpr', 'interpret'] },
  { fullForm: 'in loco', variants: ['in loc'], suffix: true },
  { fullForm: 'indeclinable', variants: ['indecl'] },
  { fullForm: 'indefinite', variants: ['indef'] },
  { fullForm: 'infinitive', variants: ['infin'] },
  // NOTE: An italic 'init' is 'initio', and a roman one is 'initial' ("as
  // init", 90a).
  { fullForm: 'initio', variants: ['init'], romanFullForm: 'initial' },
  { fullForm: 'inventory', variants: ['inv', 'invent'], suffix: true },
  { fullForm: 'loco citato', variants: ['l c'], suffix: true },
  {
    fullForm: 'locis citatis',
    variants: ['ll cc', 'll c', 'llc'],
    suffix: true,
  },
  { fullForm: 'Lectionary', variants: ['Lect'], noCaseVariant: true },
  { fullForm: 'loquitur', variants: ['loq'] },
  { fullForm: 'liturgical', variants: ['liturg'] },
  { fullForm: 'Septuagint', variants: ['LXX'], noCaseVariant: true },
  { fullForm: 'Latin', variants: ['Lat'], noCaseVariant: true },
  { fullForm: 'martyrdom', variants: ['Mart'], noCaseVariant: true },
  {
    fullForm: 'manuscript',
    variants: ['MS'],
    noCaseVariant: true,
    suffix: true,
  },
  {
    fullForm: 'manuscripts',
    variants: ['MSS'],
    noCaseVariant: true,
    suffix: true,
  },
  { fullForm: 'metaphor', variants: ['metaph'] },
  { fullForm: 'mistranslation', variants: ['mistransl'] },
  { fullForm: 'misunderstood', variants: ['misunderst'] },
  { fullForm: 'monastery', variants: ['monast'] },
  { fullForm: 'New Testament', variants: ['NTest'], noCaseVariant: true },
  {
    // NOTE: This annotation is a source of false positives.
    fullForm: 'North',
    variants: ['N'],
    noCaseVariant: true,
    roman: true,
  },
  {
    // NOTE: This annotation is most commonly used in suffixes. It generally
    // refers to a foot(n)ote, and annotating it as 'note' is mostly correct.
    // But we haven't verified this assumption on every citation, so we omit it
    // from suffix annotations to avoid false positives. Users should be able to
    // figure it out.
    fullForm: 'note',
    variants: ['n'],
    noCaseVariant: true,
    roman: true,
  },
  { fullForm: 'negative', variants: ['neg'] },
  { fullForm: 'neuter', variants: ['neut'] },
  { fullForm: 'nominal', variants: ['nom'] },
  { fullForm: 'nomen nescio', variants: ['NN'], noCaseVariant: true },
  // NOTE: While we add an annotation for 'nos', we exclude 'no' because it
  // would introduce too many false positives!
  { fullForm: 'numbers', variants: ['nos'], noCaseVariant: true, suffix: true },
  { fullForm: 'Old Testament', variants: ['OTest'], noCaseVariant: true },
  { fullForm: 'olim penes', variants: ['olim penes'] },
  { fullForm: 'optative', variants: ['optat'] },
  // NOTE: 'P' is also a reference variant.
  { fullForm: 'Papyrus', variants: ['P'], noCaseVariant: true },
  { fullForm: 'papyrus', variants: ['pap'], suffix: true },
  { fullForm: 'page', variants: ['p'], noCaseVariant: true, suffix: true },
  // NOTE: 'part' is occasionally used as a variant for participle, but it's
  // omitted as it would otherwise produce too many false positives.
  { fullForm: 'participle', variants: ['particip', 'partic'] },
  { fullForm: 'penultimate', variants: ['penult'], suffix: true },
  { fullForm: 'penes', variants: ['penes'] },
  { fullForm: 'perfect', variants: ['perf', 'pf'] },
  {
    fullForm: 'personal pronoun',
    variants: ['pers pron'],
    noCaseVariant: true,
  },
  { fullForm: 'Persian', variants: ['Pers'], noCaseVariant: true },
  { fullForm: 'photo', variants: ['phot'], noCaseVariant: true },
  { fullForm: 'pluperfect', variants: ['pluperf', 'plupf'] },
  { fullForm: 'postpositive', variants: ['post-posit'] }, // Encountered once (as of the time of writing).
  { fullForm: 'possessive', variants: ['possess'] },
  { fullForm: 'pages', variants: ['pp'], suffix: true },
  { fullForm: 'predicate', variants: ['predic'] },
  { fullForm: 'prepositions', variants: ['preps'] },
  { fullForm: 'prepositional', variants: ['prepos', 'preposit'] }, // Encountered once (as of the time of writing).
  { fullForm: 'preterite', variants: ['preter'] },
  { fullForm: 'prologue', variants: ['prol'], suffix: true },
  { fullForm: 'quid ?', variants: ['quid ?'] },
  { fullForm: 'quod vide', variants: ['q v'] },
  { fullForm: 'quae vide', variants: ['qq v'] },
  { fullForm: 'radical', variants: ['rad'] }, // Encountered once (as of the time of writing).
  {
    fullForm: 'recto folio',
    variants: ['ro'],
    noCaseVariant: true,
    suffix: true,
  },
  { fullForm: 'reference', variants: ['ref'] },
  { fullForm: 'references', variants: ['reff'] },
  {
    // NOTE: This annotation is a source of false positives.
    fullForm: 'South',
    variants: ['S'],
    noCaseVariant: true,
    roman: true,
  },
  { fullForm: 'spiritus asper', variants: ['sp asp'] },
  { fullForm: 'sub voce', variants: ['s v'], suffix: true },
  { fullForm: 'subjunctive', variants: ['subjunct'] },
  { fullForm: 'substantive', variants: ['substant'] },
  { fullForm: 'sic erat scriptum', variants: ['sic'] },
  { fullForm: 'sic scriptum in manuscripto', variants: ['sic MS'] },
  { fullForm: 'sic scriptum in manuscriptis', variants: ['sic MSS'] },
  { fullForm: 'sic lege', variants: ['sic l'] },
  { fullForm: 'Sitzungsberichte', variants: ['Sitz'], noCaseVariant: true },
  { fullForm: 'scilicet', variants: ['sc'] },
  { fullForm: 'status constructus', variants: ['st const'] },
  { fullForm: 'status pronominalis', variants: ['st pron'] },
  { fullForm: 'Saint', variants: ['St'], noCaseVariant: true },
  { fullForm: 'subject', variants: ['subj'] },
  {
    fullForm: 'subscriptio',
    variants: ['subscr'],
    noCaseVariant: true,
    suffix: true,
  },
  { fullForm: 'subordinate', variants: ['subord'] }, // Encountered once (as of the time of writing).
  { fullForm: 'superlative', variants: ['superlat'] },
  { fullForm: 'supra', variants: ['sup', 'supra'], suffix: true },
  { fullForm: 'Syriac', variants: ['syr'] }, // Encountered once (as of the time of writing).
  { fullForm: 'tabula', variants: ['tab'], suffix: true },
  // "Tafel" is German for "Table". It's used as a suffix to German references.
  { fullForm: 'Tafel', variants: ['Taf'], suffix: true, noCaseVariant: true },
  { fullForm: 'ter', variants: ['ter'], noCaseVariant: true },
  { fullForm: 'titulus', variants: ['tit'], noCaseVariant: true, suffix: true },
  { fullForm: 'translation, translated', variants: ['transl'] },
  { fullForm: 'variants', variants: ['varr', 'vars'] },
  { fullForm: 'ultimo', variants: ['ult'], suffix: true },
  { fullForm: 'uncatalogued', variants: ['uncatal'], suffix: true },
  { fullForm: 'unpublished', variants: ['unpubl'], suffix: true },
  { fullForm: 'ut supra', variants: ['ut sup'] },
  { fullForm: 'verbal', variants: ['vbal'] },
  { fullForm: 'verbs', variants: ['vbs'] },
  { fullForm: 'videlicet', variants: ['viz'] },
  { fullForm: 'verso folio', variants: ['vo'], suffix: true },
  {
    // NOTE: This annotation is a source of false positives.
    fullForm: 'West',
    variants: ['W'],
    noCaseVariant: true,
    roman: true,
  },
];

/**
 *
 * @param abb
 */
export function* variants(abb: Abbreviation): Generator<string> {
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
  const ann: Annotation = {
    fullForm: abb.fullForm,
    fixFullForm: abb.fixFullForm,
    italic: abb.italic,
    roman: abb.roman,
    romanFullForm: abb.romanFullForm,
    suffix: abb.suffix,
  };
  Array.from(variants(abb)).forEach((variant: string) => {
    log.ensure(
      !(variant in MAPPING),
      'duplicate annotation abbreviations:',
      variant
    );
    MAPPING[variant] = ann;
  });
});
