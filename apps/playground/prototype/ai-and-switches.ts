// BuffCore's Kill switches and AI › Calls screens (v0.3 S5) as scenes and flows, with the synthetic
// switches in `data/switches.ts` and calls in `data/ai.ts`. Added to the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { aiProfileFlows, aiProfileScenes } from './ai-profiles.ts';
import {
  answeredDetail,
  answeredRequest,
  calls,
  killedDetail,
  SESSION,
  sessionCalls,
  sessionTotals,
  totals,
} from './data/ai.ts';
import { names, oneOff, switches } from './data/switches.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const switchesPage = { switches, names, onOff: tap, onOn: tap };
const callsPage = { calls, totals, filters: {}, onFilters: tap, onOpen: tap };
const callPage = { onOpen: tap, onBack: tap };

export const aiAndSwitchesScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'ops-switches',
    title: 'Kill switches · all on',
    surface: 'admin',
    view: 'KillSwitchesConsole',
    props: switchesPage,
  },
  {
    key: 'ops-switch-off-asking',
    title: 'Kill switches · switching one off asks first',
    surface: 'admin',
    view: 'KillSwitchesAsking',
    props: { ...switchesPage, ask: 'notes.title' },
  },
  {
    key: 'ops-switches-one-off',
    title: 'Kill switches · one off, with the console’s banner',
    surface: 'admin',
    view: 'KillSwitchesConsole',
    props: { ...switchesPage, switches: oneOff },
  },
  {
    key: 'ops-switch-on-asking',
    title: 'Kill switches · switching it back on asks too',
    surface: 'admin',
    view: 'KillSwitchesAsking',
    props: { ...switchesPage, switches: oneOff, ask: 'notes.title' },
  },
  {
    key: 'ai-calls',
    title: 'AI › Calls · totals, streamed calls, a fallback pair',
    surface: 'admin',
    view: 'AiCallsView',
    props: callsPage,
  },
  {
    key: 'ai-calls-session',
    title: 'AI › Calls · one session, while a switch is off',
    surface: 'admin',
    view: 'AiCallsSwitchedOff',
    props: {
      ...callsPage,
      calls: sessionCalls,
      totals: sessionTotals,
      filters: { ref: SESSION },
      off: oneOff.filter((s) => s.off),
    },
  },
  {
    key: 'ai-call-streamed',
    title: 'AI › a streamed call: steps, tool calls and the product’s checks (audited)',
    surface: 'admin',
    view: 'CallDetailView',
    props: { ...callPage, call: answeredDetail, audited: true, sameRequest: answeredRequest },
  },
  {
    key: 'ai-call-switched-off',
    title: 'AI › a call while its switch was off',
    surface: 'admin',
    view: 'CallDetailView',
    props: { ...callPage, call: killedDetail, audited: false, sameRequest: [] },
  },
  ...aiProfileScenes,
];

export const aiAndSwitchesFlows: Flow[] = [
  {
    key: 'switch-off-a-purpose',
    title: 'Switch off an AI purpose, then back on',
    steps: [
      {
        scene: 'ops-switches',
        caption: 'One switch per AI purpose, plus any a module names.',
      },
      {
        scene: 'ops-switch-off-asking',
        caption:
          'Switching notes.title off says what answers instead, how fast, and that it’s recorded.',
      },
      {
        scene: 'ops-switches-one-off',
        caption: 'While it is off, a banner over every screen names it.',
      },
      {
        scene: 'ai-calls-session',
        caption: 'AI › Calls for one session: its latest title was switched off.',
      },
      {
        scene: 'ai-call-switched-off',
        caption: 'The call never reached AI; the purpose’s fallback answered.',
      },
      { scene: 'ops-switch-on-asking', caption: 'Switching it back on asks too.' },
    ],
  },
  {
    key: 'read-a-streamed-call',
    title: 'Read a streamed call',
    steps: [
      {
        scene: 'ai-calls',
        caption:
          'Totals for the filters; streamed calls are marked, and a fallback pair shares a request.',
      },
      {
        scene: 'ai-call-streamed',
        caption:
          'What went in, each step and tool call, what came out, and the product’s checks; opening it is recorded.',
      },
    ],
  },
  ...aiProfileFlows,
];
