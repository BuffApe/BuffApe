import type { GenerationConfig } from '@buffcore/modules/generation';
import { tipRunInput } from './modules/notes/tips.ts';

/**
 * Generation in the playground: runs write tips (`content.generate.tip`); AI QA and translation
 * are in the `review` class. The QA instructions are the playground's QA playbook.
 */
export const generation: GenerationConfig = {
  kinds: { tip: { purpose: 'content.generate.tip', input: tipRunInput } },
  qa: {
    class: 'review',
    instructions: {
      v1: `Check one tip for the notes app. Pass it only if it is true of the app, clear to someone new to it, and kind in tone.
The app: members keep short notes; search finds any word in them; pinned notes stay at the top; notes sync to the member's other devices once they are back online, never while offline.
Read what is live for the same key first, so a tip doesn't contradict it. Fail it with one plain reason per problem.`,
    },
  },
  // The translation of each term, so every set says it the same way.
  glossary: { es: { notes: 'notas' } },
};
