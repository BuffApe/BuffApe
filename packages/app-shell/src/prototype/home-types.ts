// The prototype home's types: a product's page, its named states and journeys, and the look the
// runtime shows them in (PROTOTYPE.md). Development only, like the home itself.
import type { Catalog } from '@buffcore/i18n';
import type { ReactNode } from 'react';
import type { Mode } from '../themes.ts';

/** A state's name in the panel, and the key that finds its page. */
export interface PrototypeHomeState<State extends string> {
  key: State;
  /** An i18n key: the product's words for it ("Empty", "Save failed"). */
  label: string;
  /** An i18n key for the group it belongs to ("New here", "Saving"); the panel groups in order. */
  group?: string;
}

/** The named sample seeds a product offers in the studio's preview toolbar. */
export type PrototypePreviewData = 'full' | 'empty' | 'loading' | 'error';

/** The look: the display mode, the language and the text scale the app is shown in. */
export interface PrototypeLook {
  mode: Mode;
  locale: string;
  /** 1 as designed; 1.15 and 1.3 for a person who needs larger text. */
  scale: number;
}

/** A journey playing in the panel: its key and its zero-based step. */
export interface PrototypePlay {
  key: string;
  step: number;
}

/** One step of a journey: the screen it lands on, its caption and what it does. */
export interface PrototypeStep<Screen extends string, Action> {
  screen: Screen;
  /** An i18n key: the step in words. */
  caption: string;
  /** The store's actions, applied at once. */
  actions: readonly Action[];
  /** The look the step leaves the app in (a screen that changes the language). */
  look?: Partial<PrototypeLook>;
}

/** A journey: its base state and its steps. */
export interface PrototypeJourney<State extends string, Screen extends string, Action> {
  key: string;
  /** An i18n key: the journey's name. */
  title: string;
  /** An i18n key for who the journey is for in the studio's picker. */
  role?: string;
  base: State;
  steps: readonly PrototypeStep<Screen, Action>[];
}

/** What a screen calls to change the review's look (Settings' language and display). */
export interface PrototypeControls {
  look: PrototypeLook;
  setLook: (change: Partial<PrototypeLook>) => void;
}

/** What every page has: the screen it shows. */
export interface PrototypePage<Screen extends string> {
  screen: Screen;
}

export interface PrototypeHomeProps<
  Page extends { screen: Screen },
  State extends string,
  Screen extends string,
  Action,
> {
  /** The product's name, for the page's label and screen readers. */
  product: string;
  /** The product's languages, in the look menu. */
  locales: readonly string[];
  /** The product's strings, for the app's screens (the route's translator). */
  catalogs: readonly Catalog[];
  states: readonly PrototypeHomeState<State>[];
  previewStates?: Partial<Record<PrototypePreviewData, State>>;
  journeys: readonly PrototypeJourney<State, Screen, Action>[];
  /** The state the home opens on. */
  start: State;
  /** A state's page, fresh. */
  seed: (state: State) => Page;
  /** The store: every button and journey step is one of its actions. */
  reduce: (page: Page, action: Action) => Page;
  /** The app: the product's real screen for a page. */
  render: (
    page: Page,
    controls: PrototypeControls,
    dispatch: (action: Action) => void,
  ) => ReactNode;
  look: PrototypeLook;
  onLook: (change: Partial<PrototypeLook>) => void;
  /** A scene opens a journey at a step, as if it were playing. */
  play?: PrototypePlay;
  /** Inside the viewer or the workbench: the app alone, no panel. */
  embedded?: boolean;
}

/** The app's entry point: the look from the URL, the providers it needs, and the home. */
export interface PrototypeHomeRouteProps<
  Page extends { screen: Screen },
  State extends string,
  Screen extends string,
  Action,
> extends Omit<PrototypeHomeProps<Page, State, Screen, Action>, 'look' | 'onLook'> {
  /** The look a URL asks for, kept to what the product offers. */
  look?: Partial<PrototypeLook>;
}
