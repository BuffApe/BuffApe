// The feedback extension's screens (@buffcore/feedback, F2.6): a member sends feedback from the
// app, and the Owner reads and closes it in the console. Added to the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type * as app from '../app/src/prototype/views.ts';
import { feedbackDraft, feedbackItems } from './data/feedback.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const send = { draft: '', onDraft: tap, onSend: tap, sending: false, onBack: tap };

export const feedbackScenes: SceneInput<{ app: typeof app; admin: typeof admin }>[] = [
  {
    key: 'feedback-send',
    title: 'Feedback · a member writes it',
    surface: 'app',
    view: 'FeedbackView',
    props: { ...send, draft: feedbackDraft },
  },
  {
    key: 'feedback-sent',
    title: 'Feedback · sent',
    surface: 'app',
    view: 'FeedbackView',
    props: { ...send, sent: true },
  },
  {
    key: 'admin-feedback',
    title: 'Feedback · the Owner reads and closes it',
    surface: 'admin',
    view: 'FeedbackView',
    props: { items: feedbackItems, onClose: tap },
  },
];

export const feedbackFlows: Flow[] = [
  {
    key: 'send-feedback',
    title: 'A member sends feedback; the Owner closes it',
    steps: [
      { scene: 'feedback-send', caption: 'The member writes what they think, in their own words.' },
      { scene: 'feedback-sent', caption: 'It reached the team; the field is clear for another.' },
      {
        scene: 'admin-feedback',
        caption: 'The Owner reads it (an audited read) and closes what is handled.',
      },
    ],
  },
];
