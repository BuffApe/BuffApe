import { contentKinds } from '@buffcore/modules/content';
import { notificationKinds } from '@buffcore/modules/notifications';
import { defineModule } from '@buffcore/server';
import { NoteEntity } from './entity.ts';
import { household } from './household.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { notePart } from './part.ts';
import { notesPrivacy } from './privacy.ts';
import { NOTE_READY, noteReady, noteReadyJob } from './ready.ts';
import { routes } from './routes.ts';
import { minimal, team } from './seeds.ts';
import { notesStatus } from './status.ts';
import { generateTips, tipKind } from './tips.ts';

export { NoteEntity } from './entity.ts';

export default defineModule({
  key: 'notes',
  description:
    "Members keep short notes in their account, and so do its profiles on a shared device; an AI purpose suggests a member's titles, and a note written on a device tells the account's members.",
  scope: 'app',
  entities: [NoteEntity],
  migrations,
  seeds: { minimal, household, team },
  events: { note_created: { subject: 'note', props: { titled: 'boolean' } } },
  contributes: [
    notePart,
    notesStatus,
    contentKinds.add({ tip: tipKind }),
    notificationKinds.add({ [NOTE_READY]: noteReady }),
    ...notesPrivacy,
  ],
  // A subscriber: off the request path, as the person who wrote the note (the reference job).
  jobs: [noteReadyJob],
  purposes: [
    generateTips,
    {
      key: 'notes.title',
      class: 'authoring',
      kind: 'call',
      instructions: {
        v1: 'Suggest a short title (at most six words) for this note. Reply with the title only.',
      },
      prompt: (input) => (input as { body: string }).body,
      // Plain text, so it can stream ("Suggest a title"); a title longer than this is refused.
      check: (output) => (String(output).length > 80 ? 'longer than 80 characters' : undefined),
      fallback: () => 'Note',
    },
  ],
  routes,
  catalog: { en, es },
});
