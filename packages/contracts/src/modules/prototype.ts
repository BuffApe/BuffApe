import { z } from 'zod';

/** A rendered prototype scene's status, sent to its embedding window. */
export const SCENE_STATUS = 'buffcore:prototype-scene';
/** A snapshot asks the scene page to read its new query after history.replaceState. */
export const SCENE_LOOK_CHANGE = 'buffcore:prototype-look-change';
/** The exact URL query of the committed look. */
export const SCENE_LOOK_ATTR = 'data-scene-look';
/** The shell remounts its view for a look change; the snapshot checks each scene against a load. */
export const SCENE_LOOK_REUSABLE = 'data-scene-look-reusable';

/**
 * What a snapshot's `report.json` says the checks found (PROTOTYPE.md): written by `ape prototype
 * snapshot` and committed, read by whoever reviews a commit's prototype.
 */

/**
 * What `ape prototype snapshot` checks. `contrast` is text too faint to read as the page draws
 * it, in each mode; `theme` is a theme's own tokens, contrast included, in every mode; `clipped`
 * is a box past the page's inline edges with no scrolling ancestor holding it, in each mode;
 * `identical` is two different scenes whose shots are the same picture, in one theme and mode.
 */
export const PROTOTYPE_CHECKS = [
  'text',
  'overflow',
  'clipped',
  'target',
  'contrast',
  'theme',
  'identical',
  'render',
] as const;
export type PrototypeCheck = (typeof PROTOTYPE_CHECKS)[number];

/** One problem a check found: where (scene, theme, mode, language) and what. */
export const PrototypeProblem = z.object({
  check: z.enum(PROTOTYPE_CHECKS),
  /** The scene's key; absent for a theme's own problems. */
  scene: z.string().max(100).optional(),
  theme: z.string().max(60),
  /** The mode, for the checks that depend on it (`contrast`); the others are checked in light. */
  mode: z.string().max(60).optional(),
  locale: z.string().max(20).optional(),
  /** What was found, e.g. the text, or the element and its size. */
  detail: z.string().max(300),
});
export type PrototypeProblem = z.infer<typeof PrototypeProblem>;
