// The Brand step's looks of the product's own, and where the work on them stands, read from the
// files alone (design/references.md, design/looks.ts) and whether the Brand turn is running.
import type { StudioState } from '@buffcore/contracts/workbench';
import type { Direction } from '../studio/loop/types.ts';

export type WorkKey = 'study' | 'learn' | 'make' | 'draw';
export type WorkState = 'done' | 'running' | 'waiting' | 'partial';

export interface LooksProgress {
  /** Working: the agent is still at it. Ready: the looks are there and it has stopped. */
  stage: 'working' | 'ready';
  work: { key: WorkKey; state: WorkState }[];
  products: string[];
  skipped: number;
  /** The study reached no product, or some it skipped; unset when it was whole. */
  gaps?: 'none' | 'some';
  looks: Direction[];
}

type Plan = NonNullable<StudioState['plan']>;

/** A look as a direction card: drawn by the real app in the look (its own theme once applied). */
export function lookDirection(
  look: NonNullable<Plan['looks']>[number],
  applied: boolean,
): Direction {
  const color = (token: string) => look.colors[token] ?? '';
  return {
    id: look.id,
    name: look.name,
    line: look.line,
    voice: look.voice,
    theme: '',
    ...(applied ? {} : { preview: look.preview }),
    type: look.type,
    radius: look.radius,
    colors: [
      { name: 'Brand', value: color('brand-solid') },
      { name: 'Tint', value: color('brand-tint') },
      { name: 'Ground', value: color('surface-page') },
      { name: 'Ink', value: color('text-strong') },
    ].filter((swatch) => swatch.value),
  };
}

/** The Brand turn (not a change's) is running: a step's chat is titled by its step. */
export function brandTurnRunning(state: StudioState): boolean {
  return (
    state.chats?.some(
      (chat) => chat.title === 'brand' && !chat.change && chat.state === 'running',
    ) ?? false
  );
}

/**
 * Where the looks stand, or undefined when the Brand step has none and is not making them (a
 * product from before looks, or one that skipped them): the step then offers the starters.
 */
export function looksProgress(state: StudioState): LooksProgress | undefined {
  const plan = state.plan;
  const running = brandTurnRunning(state);
  const looks = plan?.looks ?? [];
  const study = plan?.study;
  if (!running && !looks.length) return;
  if (running && !study && !looks.length && plan?.brand) return;
  const products = study?.products ?? [];
  const skipped = study?.skipped ?? 0;
  const learned = !!study?.learned || looks.length > 0;
  const made = looks.length === 3;
  const gaps = !products.length ? 'none' : skipped ? 'some' : undefined;
  const done = (finished: boolean, active: boolean): WorkState =>
    finished ? 'done' : active ? 'running' : 'waiting';
  const work: LooksProgress['work'] = [
    {
      key: 'study',
      state: learned && gaps && !running ? 'partial' : done(learned, running && !learned),
    },
    { key: 'learn', state: done(learned, false) },
    { key: 'make', state: done(made, running && learned && !made) },
    { key: 'draw', state: done(made && !running, running && made) },
  ];
  return {
    stage: running ? 'working' : 'ready',
    work,
    products,
    skipped,
    ...(gaps && !running ? { gaps } : {}),
    looks: looks.map((look) => lookDirection(look, look.id === plan?.themeKey)),
  };
}
