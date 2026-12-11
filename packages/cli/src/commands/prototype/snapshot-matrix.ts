// Which looks a snapshot draws (F113b, F113c): the floor by default, the full matrix with `--full`
// or when an input every scene shares changed since the last full report.

import { baseLanguage, CJK_PSEUDO_LOCALE, isRtl, PSEUDO_LOCALES } from '@buffcore/i18n';
import type { Theme } from '@buffcore/tokens';
import type { SnapshotReport } from './report.ts';
import { findAncestor } from './snapshot-ancestor.ts';
import { lookKey, photographed } from './snapshot-themes.ts';

/**
 * `floor`: the product's theme (the first starter when it names none), light and dark, its first
 * language and the pseudo-locales that stand in for the others (`floorLocales`), plus, for the scenes
 * it reaches, each language whose catalog changed. `full`: the floor, and every theme and mode in the
 * first language, the pseudo-locales and a sample of the others (`fullLocales`), never every language.
 */
export type Matrix = 'floor' | 'full';
/** Why: the default, the `--full` switch, or a shared input changed since the last full report. */
export type MatrixReason = 'floor' | 'switch' | 'shared';

const FLOOR_MODES = ['light', 'dark'];

export interface MatrixRun {
  looks: readonly Theme[];
  product: string;
  locales: readonly string[];
  /** Unset: the full matrix. */
  matrix?: Matrix | undefined;
  /** The commit a full run's sample of languages is picked by. */
  commit?: string | undefined;
  /** The selector's added looks (S3c), by scene: drawn on top of the floor, never in its place. */
  extraLooks?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  /** The added languages, by scene: those whose catalog changed since the last report. */
  changedLocales?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
}

const PSEUDO: readonly string[] = [...PSEUDO_LOCALES, CJK_PSEUDO_LOCALE];
const CJK = new Set(['zh', 'ja', 'ko']);
const isPseudo = (locale: string) => PSEUDO.includes(locale);
const isCjk = (locale: string) => CJK.has(baseLanguage(locale));

/** Every language a run can draw: the product's, `en-XA`, `ar-XB`, and `en-XC` with a CJK language. */
export function runLocales(locales: readonly string[]): string[] {
  const cjk = locales.some((locale) => !isPseudo(locale) && isCjk(locale));
  return [...new Set([...locales, ...PSEUDO_LOCALES, ...(cjk ? [CJK_PSEUDO_LOCALE] : [])])];
}

/** How many languages beyond the first a full run draws in every theme and mode. */
const FULL_SAMPLE = 2;

/**
 * A full run's languages: the first, every pseudo-locale, and two more of the product's, picked by
 * the commit, so that over many commits each is drawn and a run never grows with their number.
 */
export function fullLocales(locales: readonly string[], commit = ''): string[] {
  const own = locales.filter((locale) => !isPseudo(locale));
  const others = own.slice(1);
  const at = (Number.parseInt(commit.slice(0, 7), 16) || 0) % (others.length || 1);
  const sample = [...others, ...others].slice(at, at + FULL_SAMPLE);
  const kept = new Set([...own.slice(0, 1), ...sample, ...locales.filter(isPseudo)]);
  return locales.filter((locale) => kept.has(locale));
}

/**
 * The product's first language and the pseudo-locales that stand in for every language's layout:
 * `en-XA` (long text, accents) always, `en-XC` (wide characters) with a Chinese, Japanese or Korean
 * language, `ar-XB` with a right-to-left one.
 */
export function floorLocales(locales: readonly string[]): string[] {
  const own = locales.filter((locale) => !isPseudo(locale));
  return [
    ...own.slice(0, 1),
    'en-XA',
    ...(own.some(isCjk) ? [CJK_PSEUDO_LOCALE] : []),
    ...(own.some(isRtl) ? ['ar-XB'] : []),
  ];
}

type Look = { theme: Theme; mode: string; locale: string };
/** A look's name, `<theme>.<mode>.<locale>`, as the selector and the report name it. */
export const lookName = ({ theme, mode, locale }: Look) => `${theme.key}.${mode}.${locale}`;

const every = (themes: readonly Theme[], locales: readonly string[], floor: boolean) =>
  themes.flatMap((theme) =>
    Object.keys(theme.color)
      .filter((mode) => !floor || FLOOR_MODES.includes(mode))
      .flatMap((mode) => locales.map((locale) => ({ theme, mode, locale }))),
  );

/** Every look there is: what the selector may pick from. */
export const allLooks = (run: MatrixRun): Look[] => every(run.looks, run.locales, false);

/**
 * The looks a scene is drawn and checked in, in order: theme, then mode, then language. Always the
 * floor, with the languages whose catalog changed for the scene; the floor run adds the looks the
 * selector picked, the full one every theme and mode in its sample of languages.
 */
export function drawnLooks(run: MatrixRun, scene?: string): Look[] {
  const own = run.looks.find((theme) => theme.key === run.product) ?? run.looks[0];
  const changed = scene === undefined ? undefined : run.changedLocales?.get(scene);
  const languages = new Set([...floorLocales(run.locales), ...(changed ?? [])]);
  const locales = run.locales.filter((locale) => languages.has(locale));
  const floor = every(own ? [own] : [], locales, true).map(lookName);
  const more =
    run.matrix === 'floor'
      ? [...((scene === undefined ? undefined : run.extraLooks?.get(scene)) ?? [])]
      : every(run.looks, fullLocales(run.locales, run.commit), false).map(lookName);
  const wanted = new Set([...floor, ...more]);
  return allLooks(run).filter((look) => wanted.has(lookName(look)));
}

/**
 * The product's languages a scene drawn in the full matrix was not drawn in, kept on its report
 * entry (and so on every copy of it), so a sample never reads as every language.
 */
export function leftOut(run: MatrixRun, scene: string) {
  if (run.matrix === 'floor') return {};
  const drawn = new Set(drawnLooks(run, scene).map((look) => look.locale));
  const languagesNotDrawn = run.locales.filter((locale) => !drawn.has(locale));
  return languagesNotDrawn.length ? { languagesNotDrawn } : {};
}

/** Whether a scene drawn in `had` covers a run that draws `wants` (an older report's scene: full). */
export const covers = (had: Matrix | undefined, wants: Matrix | undefined) =>
  (had ?? 'full') === 'full' || wants === 'floor';

/**
 * The matrix a run draws: full with the switch; full when the shared inputs differ from those of the
 * last full report (the nearest ancestor's `fullInputs`), or are unknown; else the floor.
 */
export function chooseMatrix(
  full: boolean | undefined,
  current: string | undefined,
  ancestor: Pick<SnapshotReport, 'fullInputs'> | undefined,
): { matrix: Matrix; reason: MatrixReason } {
  if (full) return { matrix: 'full', reason: 'switch' };
  if (current === undefined || ancestor?.fullInputs !== current)
    return { matrix: 'full', reason: 'shared' };
  return { matrix: 'floor', reason: 'floor' };
}

/** The run's matrix and what its report records, from the switch and the nearest ancestor report. */
export function runMatrix(
  full: boolean | undefined,
  parts: string | undefined,
  root?: string,
  commit?: string,
) {
  const ancestor = !root || !commit ? undefined : findAncestor(root, commit)?.report;
  const { matrix, reason } = chooseMatrix(full, parts, ancestor);
  return {
    matrix,
    matrixReason: reason,
    fullInputs: matrix === 'full' ? parts : ancestor?.fullInputs,
    /** The last report's source commit: a run draws the languages changed since. */
    base: ancestor?.commit,
  };
}

const MATRICES: readonly (Matrix | undefined)[] = [undefined, 'floor', 'full'];

/**
 * What `ape prototype version` accepts, judged scene by scene on what was drawn: each scene's matrix
 * is the floor or the full one, covers the report's (`covers`, as reuse: a full report holds no floor
 * scene, reused or not), and its pictures are exactly that matrix's: the product's theme light and
 * dark (the floor), or every theme light and the product's dark (full). The report's languages hold
 * `en-XA`, and `ar-XB` with a right-to-left language. A report written before S3b names
 * no matrix and holds no floor scene: it is judged as before.
 */
export function meetsFloor(
  report: Pick<SnapshotReport, 'matrix' | 'scenes' | 'themes' | 'locales'>,
): boolean {
  if (!MATRICES.includes(report.matrix)) return false;
  // An older ape's report names no matrix: it drew every scene in the full one, as it always did.
  if (report.matrix === undefined)
    return report.scenes.every((scene) => scene.matrix === undefined);
  const locales = report.locales ?? [];
  // `en-XC` isn't required: a report written before it joined the floor holds none.
  const needed = floorLocales(locales).filter((locale) => locale !== CJK_PSEUDO_LOCALE);
  if (!needed.every((locale) => locales.includes(locale))) return false;
  const darks = report.scenes.flatMap((scene) =>
    Object.keys(scene.screenshots).filter((look) => look.endsWith('.dark')),
  );
  const dark = darks[0];
  const product = dark?.slice(0, -'.dark'.length);
  if (!dark || !product || !report.themes?.includes(product)) return false;
  return report.scenes.every((scene) => {
    if (!MATRICES.includes(scene.matrix) || !covers(scene.matrix, report.matrix)) return false;
    const want = [...(scene.matrix === 'floor' ? [product] : report.themes), dark].sort();
    // A floor scene's selector picks (S3c) may add their own photos: the picked looks' keys, no other.
    const extra = new Set(
      scene.matrix === 'floor'
        ? (scene.extraLooks ?? []).flatMap((look) => {
            const [theme = '', mode = ''] = look.split('.');
            return report.themes?.includes(theme) && photographed(theme, mode, product)
              ? [lookKey(theme, mode)]
              : [];
          })
        : [],
    );
    const drawn = Object.keys(scene.screenshots).sort();
    const own = drawn.filter((key) => !(extra.has(key) && !want.includes(key)));
    return JSON.stringify(own) === JSON.stringify(want);
  });
}
