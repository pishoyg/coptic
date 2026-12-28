// The `Source` interface below is the consumer-facing twin of the Zod
// `SCHEMA` in `dictionary/marcion_sourceforge_net/pisaxo.ts`. Keep the two
// definitions in sync — adding, removing, or retyping a field requires
// editing both.
// NOTE: In general, fields may be absent (`undefined`) or empty-placeholder
// (`null`). This is why we account for both values below.

/** A fix whose interpretation is that of the reference it names. */
export const REFERENCE: unique symbol;
/** A fix whose interpretation is that of the annotation it names. */
export const ANNOTATION: unique symbol;
/**
 * Fix is the interpretation of a prefix or a postfix: its own text, a null
 * placeholder, or an interpretation borrowed from an annotation (`ANNOTATION`)
 * or from another reference (`REFERENCE`). The prefix 'Ostr' of
 * 'Ostr Univ Coll London' looks up the annotation 'Ostr' ('ostracon'), while
 * the postfix 'BM' of 'Sh BM' looks up the reference 'BM'.
 */
export type Fix = string | null | typeof REFERENCE | typeof ANNOTATION;

export const DATA: Source[];

/**
 * Source represents a source, and the different variants, postfixes, and
 * prefixes used to cite it.
 */
export interface Source {
  // TODO: (#522) Tighten `title` once every entry has real data — drop `?`
  // and `| null`.

  /** title is the full title of the source. This could be HTML or plain text.
   */
  readonly title?: string | null;
  /**
   * description contains the full HTML description of the source, including
   * bibliographical details and hyperlinks. It's absent if the title says it
   * all, or if the source is yet to be described. It's never null or empty.
   */
  readonly description?: string[];

  /** variants is a list of abbreviation forms used to cite this source in
   * Crum's text. Sources were often cited inconsistently, which is why we
   * provide you with a list, so you can specify all alternatives.
   */
  readonly variants: string[];
  /** postfixes is a list of all postfixes that this abbreviation can bear.
   *
   * Notice that postfixes are distinct from suffixes. Postfixes are part of
   * the abbreviation, and they're usually (although not always) written in a
   * single word along with the original abbreviation. They make the original
   * abbreviation more specific, by referring to a place or department.
   * On the other hand, suffixes are numbers or number-like affixes, and
   * they're never written with the abbreviation as one word.
   * See examples of postfixes below.
   *
   * The fact that postfixes are parsable if written with the variant as a
   * single word, while suffixes must be separate, sometimes forces us to record
   * some otherwise-would-be suffixes as postfixes in order to be able to parse
   * them.
   * For example, 'BM' and 'BMOr' refer to the same source. 'Or' (for
   * 'oriental') is more appropriately treated as a suffix rather than a
   * postfix, but we treat it as a postfix because it's written as 'BMOr' not
   * 'BM Or'.
   *
   * See `Fix` for how a postfix is interpreted.
   */
  readonly postfixes?: Record<string, Fix> | null;
  /** prefixes is a list of all prefixes that this abbreviation can bear.
   *
   * Prefixes mirror postfixes, but they precede the variant rather than
   * follow it. For example, the 'P' of 'PCaiCoptMus' stands for 'papyrus'.
   *
   * Prefixes are far less common than postfixes.
   *
   * See `Fix` for how a prefix is interpreted.
   *
   * A citation can bear one prefix and one postfix at once, as in
   * 'OstrLouvre SN'.
   */
  readonly prefixes?: Record<string, Fix> | null;
}
