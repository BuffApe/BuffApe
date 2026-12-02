// The comp (0.8.43): the three screens that decide Notes' look, the ones a member sees most (the
// list, writing a note, Settings). `ape prototype snapshot --scene 'comp/*'` shoots them apart from
// the other scenes, at the first surface's width (desktop: no `Surface:` line in plan/structure.md).
import type { SceneInput } from '@buffcore/config';
import type * as app from '../app/src/prototype/views.ts';
import { languages, member } from './data/member.ts';
import { notes } from './data/notes.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const notesView = {
  notes,
  loading: false,
  draft: '',
  onDraft: tap,
  onSave: tap,
  saving: false,
  onSettings: tap,
  suggestTitle: { state: 'idle', disabled: true, onPress: tap },
} as const;

export const compScenes: SceneInput<{ app: typeof app }>[] = [
  {
    key: 'comp/notes',
    title: 'Comp · your notes',
    surface: 'app',
    group: 'Comp',
    view: 'NotesView',
    props: notesView,
  },
  {
    key: 'comp/write',
    title: 'Comp · writing a note',
    surface: 'app',
    group: 'Comp',
    view: 'NotesView',
    props: { ...notesView, draft: 'Pick up the bike from the repair shop' },
  },
  {
    key: 'comp/settings',
    title: 'Comp · Settings',
    surface: 'app',
    group: 'Comp',
    view: 'SettingsView',
    props: {
      languages,
      locale: 'en',
      onLocale: tap,
      mode: 'system',
      onMode: tap,
      email: member.email,
      onSignOut: tap,
      onBack: tap,
    },
  },
];
