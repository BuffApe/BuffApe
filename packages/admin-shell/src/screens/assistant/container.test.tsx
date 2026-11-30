import type { AssistantAnswer, AssistantAsk, AssistantPlan } from '@buffcore/contracts/automation';
import { createI18n } from '@buffcore/i18n';
import { createClient } from '@buffcore/sdk';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { AdminContext } from '../../admin-context.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { fakeFetch, type Handlers, owner, product, renderIn } from '../../test/helpers.tsx';
import { AssistantScreen } from './AssistantScreen.tsx';
import { mapAsk } from './map-ask.ts';

const purpose = { key: 'assistant.ask', receives: ['content'] } as const;
const created: AssistantAsk = {
  id: '01928c6e-0000-7000-8000-000000000001',
  question: 'Read the library',
  state: 'asking',
  answer: null,
  failure: null,
  callId: null,
  createdAt: '2026-11-04T12:00:00.000Z',
  answeredAt: null,
};
const answer: AssistantAnswer = {
  text: 'Three books are available.',
  plan: {
    title: 'Invented people and channels',
    steps: [],
  },
  reads: [
    {
      actionKey: 'library.count',
      description: 'Read the book count',
      input: {},
      state: 'done',
      reason: null,
    },
  ],
};
const answered: AssistantAsk = { ...created, state: 'answered', answer };
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

function start(initial = created, writes: Handlers = {}) {
  let ask = initial;
  const fetch = fakeFetch({
    'GET /v1/admin/assistant/purpose': () => ({ body: purpose }),
    'POST /v1/admin/assistant/asks': () => ({ body: ask }),
    [`GET /v1/admin/assistant/asks/${created.id}`]: () => ({ body: ask }),
    ...writes,
  });
  const api = createClient({ baseUrl: 'http://api.test', fetch: fetch.fetch });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  renderIn(
    <QueryClientProvider client={client}>
      <AdminContext.Provider
        value={{
          api,
          product,
          environment: 'development',
          me: owner,
          signOut: async () => {},
          contentKinds: {},
          people: { accountTabs: [], profileTabs: [] },
          inboxKinds: {},
          overview: [],
        }}
      >
        <AssistantScreen />
      </AdminContext.Provider>
    </QueryClientProvider>,
  );
  return {
    fetch,
    setAsk: (next: AssistantAsk) => {
      ask = next;
    },
  };
}

async function askQuestion() {
  const input = await screen.findByLabelText('What do you want to know or do?');
  fireEvent.change(input, { target: { value: created.question } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
}

describe('Assistant container', () => {
  it.each([
    ['en', 'Other data', 'Another channel'],
    ['es', 'Otros datos', 'Otro canal'],
  ])('uses translated fallbacks rather than raw codes: %s', (locale, kind, channel) => {
    const t = createI18n({ catalogs: [adminCatalog], locale }).forLocale(locale);
    const mapped = mapAsk(
      { key: 'assistant.ask', receives: ['secret_kind_code'] },
      {
        ...answered,
        answer: {
          ...answer,
          reads: [
            {
              actionKey: 'connect.describe_product',
              description: 'Installed',
              input: {},
              state: 'done',
              reason: null,
              discovery: {
                packages: [],
                channels: [
                  { key: 'secret_channel_code', module: 'extension', consent: null, action: null },
                ],
              },
            },
          ],
        },
      },
      t,
    );
    expect(mapped.purpose.sees).toBe(kind);
    expect(mapped.channels[0]?.label).toBe(channel);
    expect(JSON.stringify(mapped.purpose)).not.toContain('secret_kind_code');
  });
  it('maps empty, asking and answered, polls while asking and stops once answered', async () => {
    const api = start();
    expect(await screen.findByText(/It sees written content/)).toBeTruthy();
    await askQuestion();
    expect(await screen.findByText(created.question)).toBeTruthy();
    api.setAsk(answered);
    expect(await screen.findByText(answer.text, {}, { timeout: 2500 })).toBeTruthy();
    // A read shows in the reader’s words with its key, never the English text written for an AI.
    expect(screen.getByText('Read: library.count')).toBeTruthy();
    expect(screen.queryByText('Read the book count')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Make a plan' })).toBeNull();
    expect(screen.queryByText('Invented people and channels')).toBeNull();
    const count = api.fetch.calls.filter((c) =>
      c.key.startsWith('GET /v1/admin/assistant/asks/'),
    ).length;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(
      api.fetch.calls.filter((c) => c.key.startsWith('GET /v1/admin/assistant/asks/')),
    ).toHaveLength(count);
  });

  it('shows a failed run and starts another question', async () => {
    start({ ...created, state: 'failed', failure: 'asker_gone' });
    await askQuestion();
    expect(await screen.findByText('The assistant could not answer')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ask something else' }));
    expect(await screen.findByLabelText('What do you want to know or do?')).toBeTruthy();
  });

  it('uses only successful discovery reads for channel and consent counts, never model text', () => {
    const t = ((key: string) => key) as Parameters<typeof mapAsk>[2];
    const data = mapAsk(
      { ...purpose, receives: [] },
      {
        ...answered,
        answer: {
          ...answer,
          reads: [
            {
              actionKey: 'connect.describe_product',
              description: 'Installed',
              input: {},
              state: 'done',
              reason: null,
              discovery: {
                packages: [],
                channels: [
                  { key: 'email', module: 'notifications', consent: 'marketing', action: null },
                ],
              },
            },
            {
              actionKey: 'connect.list_reachable',
              description: 'Consent',
              input: { params: { userId: 'person' } },
              state: 'done',
              reason: null,
              discovery: { channels: ['email'] },
            },
            {
              actionKey: 'connect.list_reachable',
              description: 'Denied',
              input: { params: { userId: 'other' } },
              state: 'refused',
              reason: 'forbidden',
              discovery: { channels: ['email'] },
            },
          ],
        },
      },
      t,
    );
    expect(data.channels).toMatchObject([{ key: 'email', agreed: 1, reachable: 1 }]);
    expect(data.found).toBe(1);
    expect(data.people).toEqual([]);
    expect(data.reads.at(-1)?.state).toBe('refused');
  });
});

const plan: AssistantPlan = {
  title: 'A checked plan',
  stage: 'planned',
  approval: null,
  approvalId: null,
  aiMicro: 12345,
  steps: [
    {
      id: '01928c6e-0000-7000-8000-000000000002',
      actionKey: 'library.send',
      summary: 'Send the message',
      input: {
        params: { messageId: 'kept-address' },
        body: { text: 'Hello', recipients: ['one', 'two'] },
      },
      fields: [
        { key: 'text', label: 'Message', kind: 'string', long: true },
        { key: 'subject', label: 'Subject', kind: 'string', long: false },
      ],
      when: { kind: 'now' },
      state: 'proposed',
      reason: null,
      alwaysHuman: false,
      recipients: ['one', 'two'],
      sendMicro: null,
    },
  ],
};
const signature = {
  kind: 'plan' as const,
  signatures: [
    { by: owner.user.id, at: created.createdAt, commit: 'a'.repeat(40), fingerprint: 'signed' },
  ],
};
const drafted: AssistantAsk = {
  ...answered,
  answer: {
    ...answer,
    plan: {
      title: plan.title,
      steps: plan.steps.map((s) => ({
        actionKey: s.actionKey,
        input: s.input,
        summary: s.summary,
        when: s.when,
        state: 'proposed' as const,
        reason: null,
      })),
    },
  },
};
const planned = { ...answered, plan };
const prefix = `/v1/admin/assistant/asks/${created.id}`;

it.each(['planned', 'running', 'waiting', 'stopped', 'done'] as const)(
  'maps the persisted %s stage and authoritative facts',
  (stage) => {
    const t = createI18n({ catalogs: [adminCatalog], locale: 'en' }).forLocale('en');
    const mapped = mapAsk(
      { ...purpose, receives: ['content'] },
      { ...planned, plan: { ...plan, stage } },
      t,
    );
    expect(mapped.stage).toBe(stage);
    expect(mapped.plan).toMatchObject({
      people: 2,
      aiMicro: 12345,
      steps: [{ sendMicro: null, reach: { people: 2 } }],
    });
  },
);

it('proposes, edits input and a time, saves, removes and discards through the plan routes', async () => {
  const reply = (next: AssistantPlan | null) => {
    const ask = { ...drafted, plan: next };
    api.setAsk(ask);
    return { body: ask };
  };
  const api = start(drafted, {
    [`POST ${prefix}/plan`]: () => reply(plan),
    [`POST ${prefix}/steps/${plan.steps[0]?.id}`]: (body) => {
      const change = body as Pick<AssistantPlan['steps'][number], 'input' | 'when'>;
      return reply({ ...plan, steps: plan.steps.map((s) => ({ ...s, ...change })) });
    },
    [`POST ${prefix}/steps/${plan.steps[0]?.id}/remove`]: () => reply({ ...plan, steps: [] }),
    [`POST ${prefix}/discard`]: () => reply(null),
  });
  await askQuestion();
  fireEvent.click(await screen.findByRole('button', { name: 'Propose a plan' }));
  expect(await screen.findByText('A checked plan')).toBeTruthy();
  expect(screen.getByText('Sending cost unknown')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Action: library.send' }));
  fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'Edited' } });
  expect(screen.queryByLabelText('Recipients')).toBeNull();
  expect(screen.getByRole('dialog').textContent).not.toContain('only those who agreed');
  expect(screen.getAllByText('2 recipients listed in its input').length).toBeGreaterThan(0);
  const advanced = screen.getByText('Advanced').closest('details');
  expect(advanced).toHaveProperty('open', false);
  expect(screen.getByLabelText('Original input (read only)')).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('Scheduled date and time (YYYY-MM-DD HH:mm)'), {
    target: { value: '2026-12-01T15:00:00Z' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save the step' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const saved = api.fetch.calls.find((c) => c.key === `POST ${prefix}/steps/${plan.steps[0]?.id}`);
  expect(saved?.body).toEqual({
    input: {
      params: { messageId: 'kept-address' },
      body: { text: 'Edited', recipients: ['one', 'two'] },
    },
    when: { kind: 'at', at: '2026-12-01T15:00:00.000Z' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove Action: library.send' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Approve the plan' })).toHaveProperty(
      'disabled',
      true,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Discard the plan' }));
  expect(await screen.findByRole('button', { name: 'Propose a plan' })).toBeTruthy();
});

it('approves once without a confirm and polls running to done with the real step audit', async () => {
  const running: AssistantPlan = {
    ...plan,
    stage: 'running',
    approval: signature,
    approvalId: created.id,
    steps: plan.steps.map((s) => ({ ...s, state: 'not-run' })),
  };
  const api = start(planned, {
    [`POST ${prefix}/approve`]: () => {
      const next = { ...answered, plan: running };
      api.setAsk(next);
      return { body: next };
    },
  });
  await askQuestion();
  fireEvent.click(await screen.findByRole('button', { name: 'Approve the plan' }));
  expect(await screen.findByText(/Running under your approval/)).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(api.fetch.calls.filter((c) => c.key === `POST ${prefix}/approve`)).toHaveLength(1);
  const done: AssistantPlan = {
    ...running,
    stage: 'done',
    steps: running.steps.map((s) => ({ ...s, state: 'done', ranAt: created.createdAt })),
  };
  api.setAsk({ ...answered, plan: done });
  expect(await screen.findByText('Done. All 1 steps ran.', {}, { timeout: 2500 })).toBeTruthy();
  expect(screen.getByText(/Send the message.*of your plan ran, under approval/)).toBeTruthy();
});

it('continues a waiting plan through Go on under the same approval', async () => {
  const waiting: AssistantPlan = {
    ...plan,
    stage: 'waiting',
    approval: signature,
    approvalId: created.id,
    steps: plan.steps.map((s) => ({
      ...s,
      state: 'waiting',
      alwaysHuman: true,
      waiting: { itemId: created.id, displayId: 'AP-1' },
    })),
  };
  const api = start(
    { ...answered, plan: waiting },
    {
      [`POST ${prefix}/continue`]: () => {
        const next: AssistantAsk = {
          ...answered,
          plan: {
            ...waiting,
            stage: 'done',
            steps: waiting.steps.map((s) => ({ ...s, state: 'done' })),
          },
        };
        api.setAsk(next);
        return { body: next };
      },
    },
  );
  await askQuestion();
  expect(await screen.findByText('Waiting for a decision in Approvals')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Go on' }));
  expect(await screen.findByText('Done. All 1 steps ran.')).toBeTruthy();
  expect(api.fetch.calls.filter((c) => c.key === `POST ${prefix}/continue`)).toHaveLength(1);
});

it('keeps an invalid edited time in the sheet and sends no edit', async () => {
  const api = start(planned);
  await askQuestion();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Action: library.send' }));
  fireEvent.change(screen.getByLabelText('Scheduled date and time (YYYY-MM-DD HH:mm)'), {
    target: { value: 'invalid-time' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save the step' }));
  expect(await screen.findByText('Enter valid input and a valid scheduled time.')).toBeTruthy();
  expect(api.fetch.calls.some((c) => c.key === `POST ${prefix}/steps/${plan.steps[0]?.id}`)).toBe(
    false,
  );
});

it('renders the console before the purpose answers, then adds its rail row', async () => {
  window.history.replaceState(null, '', '/automation/playbooks');
  let finish: ((response: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const api = fakeFetch({
    'GET /v1/me': () => ({ body: owner }),
    'GET /v1/admin/playbooks': () => ({ body: { items: [] } }),
  });
  const fetch: typeof globalThis.fetch = async (url, init) =>
    String(url).endsWith('/v1/admin/assistant/purpose') ? pending : api.fetch(url, init);
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product: { ...product, features: ['automation', 'assistant'] },
    fetch,
  });
  render(<Admin />);
  const rail = await screen.findByRole('navigation', { name: 'Console' });
  expect(within(rail).queryByRole('button', { name: 'Assistant' })).toBeNull();
  finish?.(new Response(JSON.stringify(purpose), { status: 200 }));
  expect(await within(rail).findByRole('button', { name: 'Assistant' })).toBeTruthy();
});

it('makes no purpose call and shows no Assistant row without the feature', async () => {
  window.history.replaceState(null, '', '/automation/playbooks');
  const api = fakeFetch({
    'GET /v1/me': () => ({ body: owner }),
    'GET /v1/admin/playbooks': () => ({ body: { items: [] } }),
  });
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product: { ...product, features: ['automation'] },
    fetch: api.fetch,
  });
  render(<Admin />);
  const rail = await screen.findByRole('navigation', { name: 'Console' });
  expect(within(rail).queryByRole('button', { name: 'Assistant' })).toBeNull();
  expect(api.calls.some((call) => call.key.includes('/assistant/'))).toBe(false);
});

it('stops an approved plan through the action bar and maps the person-stopped state', async () => {
  const running: AssistantPlan = {
    ...plan,
    stage: 'running',
    approval: signature,
    approvalId: created.id,
  };
  const api = start(
    { ...answered, plan: running },
    {
      [`POST ${prefix}/stop`]: () => {
        const next: AssistantAsk = {
          ...answered,
          plan: {
            ...running,
            stage: 'stopped',
            stoppedBy: { id: owner.user.id, at: created.createdAt },
            steps: running.steps.map((s) => ({ ...s, state: 'not-run' })),
          },
        };
        api.setAsk(next);
        return { body: next };
      },
    },
  );
  await askQuestion();
  fireEvent.click(await screen.findByRole('button', { name: 'Stop the plan' }));
  expect(await screen.findByText('You stopped this plan')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Stop the plan' })).toBeNull();
  expect(api.fetch.calls.filter((c) => c.key === `POST ${prefix}/stop`)).toHaveLength(1);
});
