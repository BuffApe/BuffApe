// Made-up data for the Assistant scenes: Riverbend Bakery's console, where Marco is
// the Owner. The founder's example: email the people who answered the intake form a certain way,
// and from the answers propose a campaign. Every name, number and amount here is invented.
import type * as admin from '../../admin/src/prototype/views.ts';

export const question =
  'Email the people who said on the wholesale intake form that they’d order weekly, and from their answers propose a campaign to reach them.';

export const purpose = {
  key: 'assistant.ask',
  sees: 'contact details and ordinary form answers',
  keepsOut: 'health answers and children’s data',
};

export const examples = [
  'Email the people who answered the intake form a certain way.',
  'Which of this month’s waitlist sign-ups agreed to email?',
  'Draft a campaign for the café owners who asked about delivery.',
];

const readForm: admin.AssistantRead = {
  id: 'r1',
  action: 'Read the answers to the wholesale intake form',
  actionKey: 'forms.answers',
  found: '41 answers. 14 people said they would order weekly.',
  state: 'done',
};
const readPeople: admin.AssistantRead = {
  id: 'r2',
  action: 'Look up how to reach those 14 people',
  actionKey: 'people.contacts',
  found: 'All 14 have an email address. 5 have the app installed.',
  state: 'done',
};
const readConsent: admin.AssistantRead = {
  id: 'r3',
  action: 'Check who agreed to which channel',
  actionKey: 'consent.list',
  found: '11 agreed to email, 4 to app notifications, none to text.',
  state: 'done',
};

export const readsWorking: admin.AssistantRead[] = [
  readForm,
  { ...readPeople, found: undefined, state: 'running' },
  { ...readConsent, found: undefined, state: 'next' },
];
export const readsDone = [readForm, readPeople, readConsent];

export const channels: admin.AssistantChannel[] = [
  { key: 'email', label: 'Email', canSend: true, reachable: 14, agreed: 11 },
  { key: 'push', label: 'App notification', canSend: true, reachable: 5, agreed: 4 },
  {
    key: 'sms',
    label: 'Text message',
    canSend: false,
    reachable: 0,
    agreed: 0,
    note: 'No installed extension sends text messages, and no one found agreed to them.',
  },
];

export const people: admin.AssistantPerson[] = [
  { id: 'p1', name: 'Ines Moreno', agreedTo: ['email', 'push'] },
  { id: 'p2', name: 'Priya Nair', agreedTo: ['email'] },
  { id: 'p3', name: 'Tom Becker', agreedTo: [] },
  { id: 'p4', name: 'Lucía Ortega', agreedTo: ['email', 'push'] },
  { id: 'p5', name: 'Dee Okafor', agreedTo: ['email'] },
];

export const answer =
  'Of the 41 answers, 14 people said they would order weekly. 11 agreed to email and 4 to app notifications (12 different people in all). Most weekly orderers run a café or a small shop and asked about early delivery. I suggest a short email offering a standing weekly order with early delivery, an app notification for the 4 who use the app, and a page on your site that explains the offer.';

const step = (
  s: Partial<admin.PlanStep> & Pick<admin.PlanStep, 'id' | 'action'>,
): admin.PlanStep => ({
  actionKey: '',
  summary: '',
  fields: [],
  aiMicro: 0,
  sendMicro: 0,
  when: { kind: 'now' },
  state: 'proposed',
  ...s,
});

const sendAt = '2026-11-05T09:00:00.000Z';

export const draftStep = step({
  id: 's1',
  action: 'Write the campaign email',
  actionKey: 'content.draft',
  summary:
    'The AI writes the subject and message from the form’s ordinary answers. Nothing is sent yet.',
  fields: [
    { key: 'subject', label: 'Subject', value: 'A standing order, delivered before you open' },
    {
      key: 'body',
      label: 'Message',
      long: true,
      value:
        'Hi {first name},\n\nYou told us you would order weekly. Set up a standing order and we will deliver before 7 a.m.\n\nMarco at Riverbend Bakery',
    },
  ],
  aiMicro: 31_000,
});
export const emailStep = step({
  id: 's2',
  action: 'Email the weekly orderers',
  actionKey: 'messages.send',
  summary: 'Sends that email to the 11 people who agreed to email.',
  fields: [
    { key: 'subject', label: 'Subject', value: 'A standing order, delivered before you open' },
  ],
  reach: { people: 11, channel: 'Email' },
  sendMicro: 44_000,
  when: { kind: 'at', at: sendAt },
});
export const pushStep = step({
  id: 's3',
  action: 'Send an app notification',
  actionKey: 'push.send',
  summary: 'A short note to the 4 who agreed to app notifications.',
  fields: [{ key: 'title', label: 'Title', value: 'Standing orders are open' }],
  reach: { people: 4, channel: 'App notification' },
  when: { kind: 'at', at: sendAt },
});
export const publishStep = step({
  id: 's4',
  action: 'Publish the “Weekly orders” page',
  actionKey: 'content.publish',
  summary: 'Puts the offer on your site for everyone who visits.',
  fields: [{ key: 'page', label: 'Page', value: 'Weekly orders' }],
  reach: { channel: 'Your site' },
  alwaysHuman: true,
});
export const refusedStep = step({
  id: 's5',
  action: 'Tailor each email to the person’s allergy note',
  actionKey: 'ai.personalize',
  summary: 'Would write a line for each person from their answers.',
  reach: { people: 11, channel: 'Email' },
  state: 'refused',
  refusal: {
    field: 'Allergy notes',
    reason:
      'This is a health answer. The assistant’s AI is not cleared for health answers, so I kept it out and did not read it. The email is written without it.',
  },
});

export const planSteps = [draftStep, emailStep, pushStep, publishStep];
export const plan: admin.AssistantPlan = {
  title: 'Reach the weekly orderers',
  steps: planSteps,
  people: 12,
};

export const whenChoices = [sendAt, '2026-11-06T09:00:00.000Z', '2026-11-09T09:00:00.000Z'];

const approvedBy = { name: 'Marco', at: '2026-11-05T08:59:40.000Z', id: 'AP-31' };
const set = (states: admin.StepState[], extra: Partial<admin.PlanStep>[] = []) =>
  planSteps.map((s, i) => ({ ...s, state: states[i] ?? 'next', ...extra[i] }));

export const runningPlan: admin.AssistantPlan = {
  ...plan,
  approvedBy,
  steps: set(['done', 'running', 'next', 'next'], [{ ranAt: '2026-11-05T08:59:50.000Z' }]),
};
export const stoppedPlan: admin.AssistantPlan = {
  ...plan,
  approvedBy,
  steps: set(
    ['done', 'failed', 'not-run', 'not-run'],
    [
      {},
      {
        failure: {
          what: 'The email service refused the batch before sending: the sender address is not verified. No one was emailed.',
          todo: 'Verify the sender in Services › Email, then run again from step 2.',
        },
      },
    ],
  ),
};
export const waitingPlan: admin.AssistantPlan = {
  ...plan,
  approvedBy,
  steps: set(['done', 'done', 'done', 'waiting']),
};
export const donePlan: admin.AssistantPlan = {
  ...plan,
  approvedBy,
  steps: set(['done', 'done', 'done', 'done']),
};

export const auditDone: admin.AssistantAuditLine[] = [
  {
    at: '2026-11-05T08:59:50.000Z',
    stepId: 's1',
    text: 'Step 1: wrote the campaign email (AI $0.03), as Marco’s approval AP-31.',
  },
  {
    at: '2026-11-05T09:00:03.000Z',
    stepId: 's2',
    text: 'Step 2: emailed 11 people (sending $0.04), as Marco’s approval AP-31.',
  },
  {
    at: '2026-11-05T09:00:05.000Z',
    stepId: 's3',
    text: 'Step 3: sent an app notification to 4 people, as Marco’s approval AP-31.',
  },
  {
    at: '2026-11-05T09:12:40.000Z',
    stepId: 's4',
    text: 'Step 4: published “Weekly orders”. Marco approved this step on its own, AP-32.',
  },
];

export const base: admin.AssistantData = {
  stage: 'empty',
  purpose,
  examples,
  reads: [],
  channels: [],
  people: [],
  audit: [],
};

export const personStoppedPlan: admin.AssistantPlan = {
  ...plan,
  approvedBy,
  stoppedBy: { id: 'marco', at: '2026-11-05T09:01:00.000Z' },
  steps: set(['done', 'not-run', 'not-run', 'not-run']),
};
