// Notes' prototype home: the real app over the store, with the states and journeys panel outside
// it (PROTOTYPE.md; PROCESS.md stage 4). The app is at /prototype on the web app; a scene can open
// one named state (`NotesScene`). Development only: the route loads it behind `__DEV__`.
import {
  PrototypeHomeRoute,
  type PrototypeHomeState,
  type PrototypeLook,
  type PrototypePlay,
} from '@buffcore/app-shell/prototype';
import en from '../app/src/i18n/en.ts';
import es from '../app/src/i18n/es.json' with { type: 'json' };
import product from '../buffcore.config.ts';
import { NOTES_JOURNEYS } from './journeys.ts';
import { NotesApp } from './notes-app.tsx';
import { NOTES_STATES, type NotesState, START_STATE, seedFor } from './seeds.ts';
import { reduce } from './store.ts';

/** The state labels, as i18n keys: the panel's own words. */
const LABELS: Record<NotesState, string> = {
  'first-run': 'playground.prototype.state.firstRun',
  empty: 'playground.prototype.state.empty',
  one: 'playground.prototype.state.one',
  many: 'playground.prototype.state.many',
  long: 'playground.prototype.state.long',
  slow: 'playground.prototype.state.slow',
  'load-failed': 'playground.prototype.state.loadFailed',
  'save-failed': 'playground.prototype.state.saveFailed',
  offline: 'playground.prototype.state.offline',
  saved: 'playground.prototype.state.saved',
  suggesting: 'playground.prototype.state.suggesting',
  'suggestion-off': 'playground.prototype.state.suggestionOff',
  'signed-out': 'playground.prototype.state.signedOut',
  'wrong-password': 'playground.prototype.state.wrongPassword',
  settings: 'playground.prototype.state.settings',
};

/** The panel's groups, in the order a person meets them. */
const GROUPS: Record<NotesState, string> = {
  'first-run': 'playground.prototype.group.new',
  empty: 'playground.prototype.group.new',
  one: 'playground.prototype.group.notes',
  many: 'playground.prototype.group.notes',
  long: 'playground.prototype.group.notes',
  slow: 'playground.prototype.group.list',
  'load-failed': 'playground.prototype.group.list',
  'save-failed': 'playground.prototype.group.saving',
  offline: 'playground.prototype.group.saving',
  saved: 'playground.prototype.group.saving',
  suggesting: 'playground.prototype.group.title',
  'suggestion-off': 'playground.prototype.group.title',
  'signed-out': 'playground.prototype.group.door',
  'wrong-password': 'playground.prototype.group.door',
  settings: 'playground.prototype.group.settings',
};

const STATES: readonly PrototypeHomeState<NotesState>[] = NOTES_STATES.map((key) => ({
  key,
  label: LABELS[key],
  group: GROUPS[key],
}));

export interface PlaygroundHomeProps {
  /** The app alone, inside the viewer or the workbench: no panel. */
  embedded?: boolean;
  /** The look a URL asks for. */
  look?: Partial<PrototypeLook>;
  /** A scene opens a journey at a step. */
  play?: PrototypePlay;
  /** A scene opens a named state. */
  start?: NotesState;
}

/** Notes' home: the review surface and the app. */
export function PlaygroundHome({ embedded, look, play, start = START_STATE }: PlaygroundHomeProps) {
  return (
    <PrototypeHomeRoute
      product={product.name}
      locales={product.locales}
      catalogs={[{ en, es }]}
      states={STATES}
      previewStates={{ full: 'many', empty: 'empty', loading: 'slow', error: 'load-failed' }}
      journeys={NOTES_JOURNEYS}
      start={start}
      seed={seedFor}
      reduce={reduce}
      render={(page, controls, dispatch) => (
        <NotesApp page={page} controls={controls} dispatch={dispatch} locales={product.locales} />
      )}
      {...(embedded === undefined ? {} : { embedded })}
      {...(look === undefined ? {} : { look })}
      {...(play === undefined ? {} : { play })}
    />
  );
}
