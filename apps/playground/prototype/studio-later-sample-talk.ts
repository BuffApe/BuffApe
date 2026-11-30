// What the agent says in the studio's panel at each later moment, for Notes. The agent's words are
// made up for the drawing; what it asks of the person that only they can approve carries a seal.
import type { AgentMessage, LaterMoment } from '../admin/src/prototype/views.ts';

const you = (text: string): AgentMessage => ({ from: 'you', text });
const agent = (text: string, more: Partial<AgentMessage> = {}): AgentMessage => ({
  from: 'agent',
  text,
  ...more,
});

export const laterTalk: Record<LaterMoment, AgentMessage[]> = {
  building: [
    agent(
      'C-003 is merging. C-004 and C-005 both change the notes table, so I would let C-005 wait for C-004. Your call.',
      { warn: true },
    ),
    agent(
      'Payments is in the plan with a paid tier for AI titles. A price is always yours, so nothing builds until you set it.',
      { sealed: true },
    ),
  ],
  'agent-states': [
    agent(
      'Four of my helpers need something from you. None of them is blocked by anything but you.',
    ),
    you('Allow the command, and give Claude Code’s tasks to Codex until three.'),
  ],
  devserver: [
    agent(
      'Docker stopped answering about forty seconds ago. Postgres, Redis and the bucket run in it, so the API is waiting. I paused my checks.',
      { warn: true },
    ),
  ],
  devices: [
    agent(
      'The Android emulator is ready. For your own phone I can build a link; the iPhone needs TestFlight on your Apple account.',
    ),
  ],
  release: [
    agent(
      'Every check on main passed: 14 of 14 scenes match the approved prototype. Release 1.0 waits for you.',
      { sealed: true },
    ),
  ],
  host: [
    agent(
      'You take on the server before anything technical, so the dialog says so first. Nothing here is set up for a host.',
    ),
  ],
  live: [
    agent(
      'Release 1.0 is up and healthy. Nothing is unusual yet: I read your numbers against their own normal.',
    ),
  ],
  issues: [
    agent(
      'Four members asked to edit a note. That is a change of direction, not a fix, so I would draft a revision.',
    ),
    agent(
      'I have only read the two words you passed on. Pass the others if you want them in the plan.',
    ),
  ],
  watch: [
    agent(
      'AI calls are at four times normal since 1.0.2. I made an issue and read it: the list asks for a title again on every reload.',
      { warn: true },
    ),
  ],
  servers: [
    agent(
      'Production waits on a reboot for security updates; it is yours, and the quietest hour this week is Sunday at six. Staging is out of reach since 09:12.',
    ),
  ],
  livedevices: [
    agent(
      'Seven in ten visits are on a phone. 1.0 still runs on a third of devices; 1.0.3 changes nothing it reads.',
    ),
  ],
  setup: [
    agent(
      'Three of six still need you: Android push, Google’s account check and the app’s AI key, which was revoked.',
    ),
  ],
  work: [
    agent(
      'C-006 is building with Codex, 3 of 5 scenes match. C-011’s prototype v1 is drawn from your marks; it waits for you.',
    ),
  ],
  batch: [
    agent(
      'C-009 and C-016 passed their own checks. I am testing them together on top of main, one batch at a time.',
    ),
  ],
  catchup: [
    agent(
      'Batch 7 merged. C-006 had branched before it, so I brought main into its branch; its checks run again.',
    ),
  ],
  unplanned: [
    agent(
      'C-019 came from your push on Monday, outside the plan. I can write its change file from the commits; it only adds.',
    ),
  ],
  revision: [
    you('Editing a note should come before suggested titles go further.'),
    agent(
      'Plan v5 is a draft. It reworks C-005, pauses C-011 and keeps C-006. Merges are paused while you decide.',
      { sealed: true },
    ),
  ],
  hotfix: [
    agent(
      '41 members hit a crash in the list after 1.0.3. Going back to 1.0.2 is yours; C-014 is building the fix from 1.0.3.',
      { sealed: true, warn: true },
    ),
  ],
  releases: [
    agent(
      '1.0.3 is ready: staging has run it for a day. Releasing it, and going back, are always yours.',
      { sealed: true },
    ),
  ],
  extensions: [
    agent(
      'Feedback and Waitlist are in. A security fix for Waitlist is waiting; I can make it a change in one click.',
    ),
  ],
  upgrade: [
    agent(
      'BuffCore 0.8.0 is C-020. Waitlist is not ready for it yet: wait for its next version, or take it out in this change.',
    ),
  ],
  library: [
    agent(
      'From your brief I would look at Payments. Everything in the library says what was reviewed and when; there are no stars.',
    ),
  ],
  extpage: [
    agent(
      'Payments sends people’s email to Stripe. That is a new place for their data, so adding it needs your approval.',
      { sealed: true },
    ),
  ],
  extadd: [
    agent(
      'Adding Payments is C-018. Two things wait for you: that your processor charges its own fee, and people’s data going to Stripe.',
      { sealed: true },
    ),
  ],
  xbuild: [
    agent(
      'Waitlist plays in Notes on sample data and passes every extension check. Sending 1.0.0 for review is yours.',
    ),
  ],
};
