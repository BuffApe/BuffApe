// The journey player's pure parts: a step on a page, a page at a step, and the look at a step.
// The home's timers and panel call these; a product's tests replay the same functions.
import type { PrototypeJourney, PrototypeLook, PrototypeStep } from './home-types.ts';

/** One step on a page: its screen first, then its actions. */
export function applyStep<Page extends { screen: Screen }, Screen extends string, Action>(
  page: Page,
  step: PrototypeStep<Screen, Action>,
  reduce: (page: Page, action: Action) => Page,
): Page {
  return step.actions.reduce(reduce, { ...page, screen: step.screen });
}

/** The page at a step: the base with every step up to it applied. */
export function replayJourney<
  Page extends { screen: Screen },
  State extends string,
  Screen extends string,
  Action,
>(
  base: Page,
  journey: PrototypeJourney<State, Screen, Action>,
  step: number,
  reduce: (page: Page, action: Action) => Page,
): Page {
  let page = base;
  for (let i = 0; i <= step; i++) {
    const entry = journey.steps[i];
    if (!entry) break;
    page = applyStep(page, entry, reduce);
  }
  return page;
}

/** The look after a journey's steps up to one, from the look before it. */
export function journeyLook<State extends string, Screen extends string, Action>(
  base: PrototypeLook,
  journey: PrototypeJourney<State, Screen, Action>,
  step: number,
): PrototypeLook {
  let look = base;
  for (let i = 0; i <= step; i++) look = { ...look, ...journey.steps[i]?.look };
  return look;
}
