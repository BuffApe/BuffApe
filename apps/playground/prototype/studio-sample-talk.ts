// What the agent says in the studio's panel at each moment of the loop, for Notes. The person's own
// words are theirs; the agent's are made up for the drawing.
import type { AgentMessage, LoopMoment } from '../admin/src/prototype/views.ts';

const you = (text: string): AgentMessage => ({ from: 'you', text });
const agent = (text: string, more: Partial<AgentMessage> = {}): AgentMessage => ({
  from: 'agent',
  text,
  ...more,
});
const note = (text: string): AgentMessage => ({ from: 'system', text });

const idea =
  'A quiet place to write something down before it is forgotten. One field, one button, and a list.';
const briefChat = [
  you(idea),
  agent(
    'Got it. I’ve started plan/brief.md. Two sides will use it: members on their phones, and support in a console. That makes it B2C with a team’s side.',
  ),
  you('Yes. And nobody should ever lose a word.'),
  agent(
    'Then the brief ties every choice to that: a draft that survives a bad network, and a save that says so plainly when it fails. It doesn’t earn yet, so there is no money to approve.',
  ),
];
const askedLength = agent(
  'One thing I still need: how long may a note be? Up to 2,000 characters, or no limit?',
  { busy: true },
);

const prototypeIntro = [
  agent(
    'Prototype v1 of C-003, the notes list. Both apps run on one store, so write a note as a member and watch support see it.',
  ),
  agent(
    'These are the real screens and components the app will ship, on sample data. Nothing here touches a database or an AI provider.',
  ),
  agent(
    'The console has every section you have: the product’s own, one for each extension in the plan, and what BuffCore builds in. The map under the apps shows which is which.',
  ),
];

const approvedTalk = [
  agent(
    'C-003 v2 is approved. The build has to match it: 14 scenes, the data model and the design fingerprint.',
  ),
  note('Approved by Noor Haddad · commit 8f3c2a1 · recorded in prototype/versions/C-003.json'),
];

export const studioTalk: Record<LoopMoment, AgentMessage[]> = {
  fresh: [
    agent(
      'I’m Claude Code, running on this computer with your own plan. Tell me what you want to build, in your own words. A sentence is enough to start.',
    ),
  ],
  agents: [
    agent(
      'Ask me anything about this project. I can read the repository, run ape and git, and make changes on a branch.',
    ),
  ],
  brief: [...briefChat, askedLength],
  autopilot: [
    ...briefChat,
    agent(
      'You’re on Autopilot, so I chose how long a note may be: up to 2,000 characters. A note is one thought, and the list and the suggested title stay fast. Change it on the brief if you’d rather have no limit.',
    ),
  ],
  plan: [
    agent('The plan is three milestones and eight changes. M1 is enough to take real notes.'),
    agent(
      'I picked two extensions from BuffCore’s own: Feedback and Waitlist. You added Payments for a paid plan later: it takes money, so it’s yours to approve.',
      { sealed: true },
    ),
    note('plan/roadmap.md and 8 change files written · commit 1a9d2e0'),
  ],
  brand: [
    agent(
      'Three directions, each with a voice, colors, type and one real screen of your app. Pick one and tell me what to change. Nothing is final until you approve it.',
    ),
  ],
  'brand-picked': [
    you('Warm and human. A little more room around each note, and rounder buttons.'),
    agent(
      'Done: more space between notes, corners at 18 px on buttons and cards. Contrast passes in light and dark. The voice line stays “Got a thought? Keep it here.”',
    ),
    agent(
      'When you approve it, I write design/theme.ts and DESIGN.md from it, and every screen follows.',
      { sealed: true },
    ),
  ],
  journeys: [
    agent(
      'Eight journeys across two roles. Each step names its screen and what it does to the data, so the prototype can play them.',
    ),
    agent(
      'Notes is B2C, so there’s no client company with an admin of its own. A B2B product gets that role here too.',
    ),
  ],
  'proto-v1': prototypeIntro,
  'proto-comment': [
    agent(
      'Comment mode is on. Click any part of either app and say what should change. Each comment becomes a draft version; nothing changes in the approved one.',
    ),
  ],
  'proto-v2': [
    you(
      'Show two lines of each note, not one: I want to tell the Friday one from the Monday one without opening it.',
    ),
    agent(
      'That’s a change to one component (NoteCard) and one field (Note.preview). Support’s console doesn’t change.',
    ),
    note('Draft v2 made · commit 8f3c2a1 · 14 scenes, 1 changed'),
    agent('v1 stays as it was. Compare them, play v2, and approve it when it’s right.'),
  ],
  approved: approvedTalk,
  'proto-states': [
    agent(
      'The state strip shows the same screens with no data, while they load and when they fail, so each is designed before it is built. Pick Empty, and the list invites the first note.',
    ),
  ],
  'proto-lanes': [
    agent(
      'M2 is under way. C-005 is building with Codex, C-006’s prototype waits for you, and 1.0.3 is ready to release.',
    ),
    agent('C-011’s lane shows the list with two lines of each note, on top of everything merged.'),
  ],
  'proto-drift': [
    agent(
      'C-006’s lane branched at 1.0.1. C-012 and C-005 have merged since, so what you see is C-006 on the old Main. Catch up merges Main into its branch, then runs the checks.',
    ),
  ],
  'fs-tablet': [
    agent(
      'The prototype blown up like a design tool: journeys on the left, the device in the middle, tools on top.',
    ),
  ],
  'fs-overview': [
    agent('Overview lays every screen of the app out in order. Click one to play it.'),
  ],
  'fs-change': [
    you(
      'Support wants a count of today’s notes at a glance, and a way to read a long note without opening it.',
    ),
    agent(
      'I planned C-011 from your marks and your words only. Nothing is built until you say so.',
    ),
  ],
};
