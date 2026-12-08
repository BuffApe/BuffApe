/**
 * The prototype's scenes and flows, in the product's `prototype/scenes.ts` (PROTOTYPE.md).
 * A scene is one view with sample props; a flow is scenes in order, each with a caption.
 *
 * A scene names its view (`view: 'NotesView'`) instead of importing it: the admin console can't
 * load the app's views, nor the app the admin's. Each surface's `/_scene` route is given its
 * views by name, and the type argument checks each scene's props against its view's props:
 *
 * ```ts
 * import type * as app from '../app/src/prototype/views.ts';
 * export default defineScenes<{ app: typeof app }>({
 *   scenes: [{ key: 'notes-empty', title: 'Notes · empty', surface: 'app', view: 'NotesView', props }],
 *   flows: [{ key: 'first-note', title: 'A first note', steps: [{ scene: 'notes-empty', caption: '…' }] }],
 * });
 * ```
 */
import type { Theme } from '@buffcore/tokens';

export const SURFACES = ['app', 'admin'] as const;
export type Surface = (typeof SURFACES)[number];

/** Where a scene shows: the app on a phone, a tablet or a desktop browser, or the admin console. */
export const FRAMES = ['phone', 'tablet', 'desktop', 'admin'] as const;
export type Frame = (typeof FRAMES)[number];

export type FrameSize = { width: number; height: number };

/**
 * Each frame in CSS pixels: a common phone, tablet and desktop, and a usual console window. A
 * product sets its own desktop frame (`prototype.frame` in `buffcore.config.ts`; `frameSizes`).
 */
export const FRAME_SIZES: Record<Frame, FrameSize> = {
  phone: { width: 390, height: 844 },
  tablet: { width: 820, height: 1180 },
  desktop: { width: 1440, height: 900 },
  admin: { width: 1440, height: 900 },
};

/** The frames a product's scenes show in: the presets, with its own desktop frame when it sets one. */
export function frameSizes(product?: {
  prototype?: { frame?: FrameSize };
}): Record<Frame, FrameSize> {
  const desktop = product?.prototype?.frame;
  return desktop ? { ...FRAME_SIZES, desktop: { ...desktop } } : FRAME_SIZES;
}

/**
 * The bare page that shows one scene in a theme, mode and language, on its surface's server
 * (`base` empty: the page's own): the viewer frames it, `ape prototype snapshot` screenshots it.
 * A `scale` shows an app scene at that scale instead of its own; without one, the scene's own.
 */
export function sceneUrl(
  base: string,
  key: string,
  {
    scale,
    preview,
    ...look
  }: {
    theme: string;
    mode: string;
    locale: string;
    scale?: number;
    /** A look to draw before it is the theme (the JSON of a `LookChange`), in the fragment. */
    preview?: string;
  },
): string {
  const query = new URLSearchParams({ key, ...look, ...(scale ? { scale: String(scale) } : {}) });
  const fragment = preview ? `#${new URLSearchParams({ look: preview })}` : '';
  return `${base}/_scene?${query}${fragment}`;
}

/** Each surface's views by name (`typeof` a module of views): what its `/_scene` route renders. */
export type SceneViews = { [S in Surface]?: Record<string, unknown> };

type PropsOf<V> = V extends (props: infer P) => unknown ? P : unknown;

/** A scene as written: one view of one surface, with that view's props. */
export type SceneInput<V extends SceneViews> = {
  [S in Surface]: {
    [N in keyof V[S] & string]: {
      /** Unique among the scenes; the scene's URL carries it. */
      key: string;
      /** What the viewer lists, e.g. "Notes · empty". */
      title: string;
      surface: S;
      /** Default: `phone` for the app, `admin` for the admin console. */
      frame?: Frame;
      /**
       * The viewer's rail group for this scene, as plain words ("Notes", "Reference"). Scenes with
       * the same group sit together, in first appearance order; without one, the surface's own.
       */
      group?: string;
      /**
       * An app scene at a person's scale (the app shell's `setScale`), e.g. 1.3. Default 1. The
       * viewer's scale menu, once picked, shows it at that scale instead.
       */
      scale?: number;
      /** Layout hints this scene shows on purpose, each with why (`LayoutException`). */
      layoutExceptions?: readonly LayoutException[];
      view: N;
      /** Sample props: synthetic data only, never copied from real people. */
      props: PropsOf<NonNullable<V[S]>[N]>;
    };
  }[keyof V[S] & string];
}[Surface];

/** A checked scene: what the viewer and the `/_scene` routes read. */
export interface Scene {
  key: string;
  title: string;
  surface: Surface;
  frame: Frame;
  /** The viewer's rail group, as plain words; when unset, the surface's own. */
  group?: string;
  scale?: number;
  layoutExceptions?: readonly LayoutException[];
  view: string;
  props: unknown;
}

/**
 * A layout hint of `ape prototype snapshot` that a scene shows on purpose: an overlap, an edge
 * off its siblings', a sibling's padding or a gap off the spacing scale. `element` (words of the
 * element the hint names) sets aside only that one; without it, every hint of the kind.
 */
export interface LayoutException {
  kind: 'overlap' | 'edge' | 'padding' | 'gap';
  element?: string;
  /** Why it is meant: the review reads it. */
  reason: string;
}

/** Scenes in the order a person meets them, each step with a caption. */
export interface Flow {
  key: string;
  title: string;
  steps: readonly { scene: string; caption: string }[];
}

export interface Scenes {
  scenes: readonly Scene[];
  flows: readonly Flow[];
  /** The product's theme: `ape prototype snapshot` shows each scene in it beside the starter themes, and checks it. */
  theme?: Theme;
}

export class ScenesError extends Error {
  override name = 'ScenesError';
}

/** Check the scenes and flows: unique keys, and every flow step shows a scene that exists. */
export function defineScenes<
  V extends SceneViews = { [S in Surface]: Record<string, unknown> },
>(input: { scenes: readonly SceneInput<V>[]; flows?: readonly Flow[]; theme?: Theme }): Scenes {
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const scene of input.scenes) {
    if (keys.has(scene.key)) problems.push(`two scenes are called "${scene.key}"`);
    keys.add(scene.key);
    if (scene.layoutExceptions?.some((one) => !one.reason.trim()))
      problems.push(`scene "${scene.key}" sets aside a layout hint without a reason`);
  }
  const flows = input.flows ?? [];
  const flowKeys = new Set<string>();
  for (const flow of flows) {
    if (flowKeys.has(flow.key)) problems.push(`two flows are called "${flow.key}"`);
    flowKeys.add(flow.key);
    if (flow.steps.length === 0) problems.push(`flow "${flow.key}" has no steps`);
    for (const step of flow.steps) {
      if (!keys.has(step.scene))
        problems.push(`flow "${flow.key}" shows "${step.scene}", no scene`);
    }
  }
  if (problems.length > 0) {
    throw new ScenesError(`prototype/scenes.ts:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  }
  return {
    scenes: input.scenes.map((scene) => ({
      ...scene,
      frame: scene.frame ?? (scene.surface === 'admin' ? 'admin' : 'phone'),
    })),
    flows,
    ...(input.theme ? { theme: input.theme } : {}),
  };
}
