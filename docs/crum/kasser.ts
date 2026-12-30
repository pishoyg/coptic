import * as html from '../html.js';
import * as paths from '../paths.js';
import * as css from '../css.js';
import * as cls from './cls.js';
import * as randy from './randy.js';

const COMPLEMENTS_FOREWORD_PAGE = 'v';
const COMPLEMENTS_INTRODUCTION_PAGE = 'vii';
const COMPLEMENTS_ABBREVIATIONS_PAGE = '117';
const MORPHOLOGIQUES_INTRODUCTION_PAGE = '19';
const MORPHOLOGIQUES_ABBREVIATIONS_PAGE = '23';

/**
 * Handle all Kasser elements.
 *
 * NOTE: The books' elements are selected by class, rather than by ID. Search
 * results retain the classes but not the IDs, and a single result may hold
 * several elements of the same book.
 *
 * @param root
 * @param full
 */
export function handle(root: HTMLElement, full = true): void {
  root
    .querySelectorAll<HTMLElement>(css.c(cls.COMPLEMENTS))
    .forEach((complements: HTMLElement): void => {
      handleComplements(complements, full);
    });
  root
    .querySelectorAll<HTMLElement>(css.c(cls.MORPHOLOGIQUES))
    .forEach((morphologiques: HTMLElement): void => {
      handleMorphologiques(morphologiques, full);
    });
}

/**
 *
 * @param complements
 * @param full
 */
function handleComplements(complements: HTMLElement, full: boolean): void {
  // Only the Compléments has addenda.
  randy.handleAddenda(complements, paths.ifao);
  randy.handleFootnotes(complements);
  if (!full) {
    return;
  }
  randy.addFinePrint(
    complements,
    'Voir l’',
    html.anchor(paths.ifao(COMPLEMENTS_FOREWORD_PAGE), 'avant-propos'),
    ', l’',
    html.anchor(paths.ifao(COMPLEMENTS_INTRODUCTION_PAGE), 'introduction'),
    ' et les ',
    html.anchor(
      paths.ifao(COMPLEMENTS_ABBREVIATIONS_PAGE),
      'sigles et abréviations'
    ),
    '.'
  );
}

/**
 *
 * @param morphologiques
 * @param full
 */
function handleMorphologiques(
  morphologiques: HTMLElement,
  full: boolean
): void {
  randy.handleFootnotes(morphologiques);
  if (!full) {
    return;
  }
  randy.addFinePrint(
    morphologiques,
    'Voir l’',
    html.anchor(
      paths.ifao(MORPHOLOGIQUES_INTRODUCTION_PAGE, 'morphologiques'),
      'introduction'
    ),
    ' et les ',
    html.anchor(
      paths.ifao(MORPHOLOGIQUES_ABBREVIATIONS_PAGE, 'morphologiques'),
      'sigles et abréviations'
    ),
    '.'
  );
}
