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
 * it reaches, each language whose catalog changed. `full`: every theme, mode, language and pseudo-locale.
 */
export type Matrix = 'floor' | 'full';
/** Why: the default, the `--full` switch, or a shared input changed since the last full report. */
export type MatrixReason = 'floor' | 'switch' | 'shared';

const FLOOR_MODES = ['light', 'dark'];

export interface MatrixRun {
  looks: readonly Theme[];
  product: string;
  locales: readonly string[];
  /** Unset: the full matrix (a caller that names none keeps what every run drew before). */
  matrix?: Matrix | undefined;
  /** The selector's added looks (S3c), by scene: drawn on top of the floor, never in its place. */
  extraLooks?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  /** The floor's added languages, by scene: those whose catalog changed since the last report. */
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

/**
 * The looks a scene is drawn and checked in, in order: theme, then mode, then language. In the
 * floor, a scene also draws the languages whose catalog changed for it and the looks the selector
 * added for it, in the full matrix's order.
 */
export function drawnLooks(run: MatrixRun, scene?: string): Look[] {
  if (run.matrix !== 'floor') return every(run.looks, run.locales, false);
  const own = run.looks.find((theme) => theme.key === run.product) ?? run.looks[0];
  const changed = scene === undefined ? undefined : run.changedLocales?.get(scene);
  const languages = new Set([...floorLocales(run.locales), ...(changed ?? [])]);
  const locales = run.locales.filter((locale) => languages.has(locale));
  const floor = every(own ? [own] : [], locales, true);
  const extra = scene === undefined ? undefined : run.extraLooks?.get(scene);
  if (!extra?.size) return floor;
  const drawn = new Set(floor.map(lookName));
  return every(run.looks, run.locales, false).filter(
    (look) => drawn.has(lookName(look)) || extra.has(lookName(look)),
  );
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
  const ancestor = full || !root || !commit ? undefined : findAncestor(root, commit)?.report;
  const { matrix, reason } = chooseMatrix(full, parts, ancestor);
  return {
    matrix,
    matrixReason: reason,
    fullInputs: matrix === 'full' ? parts : ancestor?.fullInputs,
    /** The last report's source commit: a floor run draws the languages changed since. */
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
