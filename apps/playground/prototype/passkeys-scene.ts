// What the passkey scenes share: a console scene checked against its view, and its twin at 390 px.
import type { Frame, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';

export type Scene = SceneInput<{ admin: typeof admin }>;
type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;

/** Taps do nothing in a scene. */
export const tap = () => {};

/** A passkey scene: its key and title prefixed, its props checked against its view. */
export const view = <N extends keyof typeof admin>(
  key: string,
  title: string,
  name: N,
  props: PropsOf<(typeof admin)[N]>,
  frame?: Frame,
): Scene =>
  ({
    key,
    title,
    surface: 'admin',
    view: name,
    props,
    ...(frame ? { frame } : {}),
  }) as Scene;

/** The scene, and its twin at 390 px. */
export const both = <N extends keyof typeof admin>(
  key: string,
  title: string,
  name: N,
  props: PropsOf<(typeof admin)[N]>,
): Scene[] => [
  view(key, title, name, props),
  view(`${key}-phone`, `${title} · at 390 px`, name, props, 'phone'),
];
