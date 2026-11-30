// The prototype as the viewer reads it: scenes, frames, looks and scene URLs. Development only.
import { PSEUDO_LOCALES } from '@buffcore/i18n';
import { type Theme, themes } from '@buffcore/tokens';
import type { Frame } from '../components/DeviceFrame.tsx';

/** Frame sizes and scene URLs are shared with `ape prototype snapshot`. */
export { FRAME_SIZES, sceneUrl } from '@buffcore/config';
export type { Frame };

/** A scene from the product's `defineScenes` (`@buffcore/config`). */
export interface PrototypeScene {
  key: string;
  title: string;
  surface: 'app' | 'admin';
  frame: Frame;
  /** The viewer's rail group, as plain words; when unset, the surface's own. */
  group?: string;
  /** An app scene's own scale (1 when unset). */
  scale?: number;
  view: string;
  props: unknown;
}

export interface PrototypeFlow {
  key: string;
  title: string;
  steps: readonly { scene: string; caption: string }[];
}

/** What `defineScenes` returns. */
export interface PrototypeScenes {
  scenes: readonly PrototypeScene[];
  flows: readonly PrototypeFlow[];
  /** The product's theme, when the scenes name it. */
  theme?: Theme;
}

/** What every scene shows in: a theme, one of its modes, and a language. */
export interface Look {
  theme: string;
  mode: string;
  locale: string;
  /** The text scale picked for app scenes; until one is, each shows its own. */
  scale?: number;
}

/** The scale menu's choices: as designed, then a person's larger scales. */
export const SCALES = [1, 1.15, 1.3] as const;

/**
 * The app's own prototype home (`<appUrl>/prototype`), where a person plays its states and
 * journeys; with a look, the home embedded alone (`?embed=1`) in that display, language and
 * scale, as the viewer frames it. The app keeps the product's own theme: the viewer's theme switch
 * is for scenes, and a product never shows a second design system.
 */
export function appHomeUrl(
  appUrl: string,
  look?: { mode: string; locale: string; scale?: number },
  scene?: string,
): string {
  const home = `${appUrl.replace(/\/+$/, '')}/prototype`;
  if (scene !== undefined) return `${home}?${new URLSearchParams({ scene })}`;
  if (!look) return home;
  const query = new URLSearchParams({
    embed: '1',
    mode: look.mode,
    locale: look.locale,
    ...(look.scale === undefined ? {} : { scale: String(look.scale) }),
  });
  return `${home}?${query}`;
}

/** The starter themes and the product's, once each. */
export function themeChoices(product: Theme): Theme[] {
  return [themes.neutral, themes.soft, product].filter(
    (theme, i, all) => all.findIndex((x) => x.key === theme.key) === i,
  );
}

/** A theme's modes: light, dark and contrast, then any the product adds. */
export const modesOf = (theme: Theme): string[] => Object.keys(theme.color);

/** A mode's key in words, for when no catalog names it: `warm-reading` is "Warm reading". */
export const modeWords = (mode: string): string => {
  const words = mode.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The product's languages, then the pseudo-locales (longer text, right to left). */
export const localesOf = (productLocales: readonly string[]): string[] => [
  ...new Set([...productLocales, ...PSEUDO_LOCALES]),
];
