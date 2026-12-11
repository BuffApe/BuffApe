import { agentAssignmentSchema, type Chat, type StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { workbenchCatalog } from '../catalog.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { studioActions } from './actions.ts';
import { agentRows, footLine, roleRows } from './agents.ts';
import { newChatFor, openChatFor, panelFor } from './chat.ts';
import { StudioApp } from './StudioApp.tsx';
import { settle } from './test/settle.ts';

const state: StudioState = {
  product: { name: 'Fixture', branch: 'fixture' },
  agents: {
    file: { default: 'claude', work: { coding: 'codex', validation: 'codex' }, level: 'review' },
    found: [
      { id: 'claude', state: 'ready' },
      { id: 'codex', state: 'ready' },
      { id: 'opencode', state: 'signin' },
    ],
  },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
  chats: [],
};
const chat = (id = 'chat-1', page = 'brief'): Chat => ({
  id,
  page,
  title: page,
  work: 'loop',
  agent: 'claude',
  state: 'idle',
  messages: [],
});
const message = (from: 'you' | 'agent' | 'system', text: string) => ({
  from,
  text,
  at: '2026-11-03T12:00:00.000Z',
});

function fixture(initial = structuredClone(state)) {
  const chats = new Map<string, Chat>();
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path === '/api/studio') return Response.json(initial);
    if (path === '/api/agents') {
      const assignment = agentAssignmentSchema.parse(body);
      initial.agents.file ??= { default: 'claude', work: {}, level: 'guide' };
      const file = initial.agents.file;
      if (assignment.role === 'added') {
        const kept = (file.added ?? []).filter((id) => id !== assignment.agent);
        file.added = assignment.on ? [...kept, assignment.agent] : kept;
        for (const [work, id] of Object.entries(file.work))
          if (!assignment.on && id === assignment.agent) delete file.work[work as 'coding'];
        return Response.json({ ok: true });
      }
      const { role, agent } = assignment;
      if (role === 'loop') file.default = agent;
      else if (agent === null) delete file.work[role];
      else file.work[role] = agent;
      return Response.json({ ok: true });
    }
    if (path === '/api/chats') {
      const next = { ...chat(`chat-${chats.size + 1}`), ...body, title: body.page };
      chats.set(next.id, next);
      initial.chats?.push(next);
      return Response.json(next, { status: 201 });
    }
    const next = chats.get(path.split('/')[3] as string);
    if (!next) return Response.json({}, { status: 404 });
    if (path.endsWith('/send')) {
      next.state = 'running';
      next.messages.push(message('you', body.text));
      return Response.json({ ok: true }, { status: 202 });
    }
    return Response.json(next);
  });
  return { fetch, chats, data: initial };
}

/** Agents is a computer page now, reached from the settings sheet. */
async function openAgents() {
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Agents' }),
  );
}

function mount(fetch: ReturnType<typeof fixture>['fetch']) {
  const translator = createI18n({ catalogs: [adminCatalog, workbenchCatalog, studioCatalog] });
  const view = render(
    <I18nProvider translator={translator}>
      <StudioApp
        token="fixture-token"
        fetch={fetch as typeof globalThis.fetch}
        every={25}
        dark={false}
        onDark={() => {}}
      />
    </I18nProvider>,
  );
  return { ...view, translator };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the live studio agent', () => {
  it('creates a page chat, sends, and polls for the reply and takeover line', async () => {
    const f = fixture();
    mount(f.fetch);
    const composer = await screen.findByRole('textbox', { name: 'About: Brief' });
    fireEvent.change(composer, { target: { value: 'Keep my notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(f.chats.get('chat-1')?.messages).toContainEqual(message('you', 'Keep my notes')),
    );
    const next = f.chats.get('chat-1') as Chat;
    next.messages.push(
      message('system', 'claude took over from codex.'),
      message('agent', 'Notes kept.'),
    );
    next.state = 'idle';
    expect(await screen.findByText('Notes kept.')).toBeTruthy();
    expect(screen.getByText('claude took over from codex.')).toBeTruthy();
    expect(f.fetch).toHaveBeenCalledWith(
      '/api/chats',
      expect.objectContaining({ body: JSON.stringify({ page: 'brief', work: 'planning' }) }),
    );
    expect(f.fetch.mock.calls.some(([path]) => path === '/api/chats/chat-1')).toBe(true);
    for (const [, init] of f.fetch.mock.calls)
      expect(new Headers(init?.headers).get('x-ape-token')).toBe('fixture-token');
  });

  it('keeps the composer draft and chat identity when switching to Spanish', async () => {
    const f = fixture();
    const { translator } = mount(f.fetch);
    const composer = await screen.findByRole('textbox', { name: 'About: Brief' });
    fireEvent.change(composer, { target: { value: 'These notes must survive' } });
    await settle(() => translator.instance.changeLanguage('es'));
    expect((screen.getByRole('textbox', { name: /^Sobre:/ }) as HTMLTextAreaElement).value).toBe(
      'These notes must survive',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(f.chats.size).toBe(1));
    expect(f.chats.get('chat-1')?.page).toBe('brief');
  });

  it('keeps conversations on their own pages and resumes a persisted chat', async () => {
    const f = fixture();
    const first = chat();
    first.messages.push(message('agent', 'Brief reply'));
    const second = chat('chat-2', 'plan');
    second.messages.push(message('agent', 'Plan reply'));
    f.chats.set(first.id, first);
    f.chats.set(second.id, second);
    f.data.chats = [first, second];
    mount(f.fetch);
    await screen.findByText('Brief reply');
    fireEvent.click(screen.getByRole('button', { name: /Plan/ }));
    expect(await screen.findByText('Plan reply')).toBeTruthy();
    expect(screen.queryByText('Brief reply')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Brief/ }));
    expect(await screen.findByText('Brief reply')).toBeTruthy();
    expect(
      f.fetch.mock.calls.some(([path, init]) => path === '/api/chats' && init?.method === 'POST'),
    ).toBe(false);
  });

  it('uses the server containment fact for planning and loop choices', async () => {
    const initial = structuredClone(state);
    initial.contained = true;
    initial.agents.found = initial.agents.found.map((agent) => ({ ...agent, state: 'ready' }));
    const f = fixture(initial);
    mount(f.fetch);
    await openAgents();
    const planning = screen.getByRole('combobox', { name: 'Planning a change' });
    expect(within(planning).getByRole('option', { name: 'Codex' })).toBeTruthy();
    expect(within(planning).getByRole('option', { name: 'OpenCode' })).toBeTruthy();
    fireEvent.change(planning, { target: { value: 'codex' } });
    await waitFor(() => expect(f.data.agents.file?.work.planning).toBe('codex'));
    const entry = screen.getByText('OpenCode', { selector: 'strong' }).closest('li') as HTMLElement;
    fireEvent.click(within(entry).getByRole('button', { name: 'Make default' }));
    await waitFor(() => expect(f.data.agents.file?.default).toBe('opencode'));
  });

  it('adds an agent that may act without asking only after its warning, and removes it', async () => {
    const f = fixture();
    mount(f.fetch);
    await openAgents();
    const add = (value: string) => {
      fireEvent.change(screen.getByRole('combobox', { name: 'Add an agent' }), {
        target: { value },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    };
    // Choosing alone adds nothing (keyboard arrows fire change); Add does.
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Add an agent' }), {
      target: { value: 'amp' },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('You can remove it here at any time.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(f.data.agents.file?.added).toBeUndefined();
    add('amp');
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(f.data.agents.file?.added).toEqual(['amp']));
    // One that asks before acting is added at once.
    add('goose');
    await waitFor(() => expect(f.data.agents.file?.added).toEqual(['amp', 'goose']));
    const amp = (await screen.findByText('Amp', { selector: 'strong' })).closest(
      'li',
    ) as HTMLElement;
    fireEvent.click(within(amp).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(f.data.agents.file?.added).toEqual(['goose']));
  });

  it('says which jobs went back to the default when their agent is removed', async () => {
    const data = structuredClone(state);
    data.agents.file = {
      default: 'claude',
      work: { coding: 'amp' },
      level: 'guide',
      added: ['amp'],
    };
    const f = fixture(data);
    mount(f.fetch);
    await openAgents();
    expect(screen.queryByText('Coding now uses the default.')).toBeNull();
    const amp = (await screen.findByText('Amp', { selector: 'strong' })).closest(
      'li',
    ) as HTMLElement;
    fireEvent.click(within(amp).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(f.data.agents.file?.added).toEqual([]));
    expect(await screen.findByText('Coding now uses the default.')).toBeTruthy();
  });

  it('says nothing about the default when the removal was not saved', async () => {
    const data = structuredClone(state);
    data.agents.file = {
      default: 'claude',
      work: { coding: 'amp' },
      level: 'guide',
      added: ['amp'],
    };
    const f = fixture(data);
    const refused = vi.fn(async (path: string, init?: RequestInit) =>
      path === '/api/agents'
        ? Response.json({ error: 'agent_is_default' }, { status: 400 })
        : f.fetch(path, init),
    );
    mount(refused as unknown as typeof f.fetch);
    await openAgents();
    const amp = (await screen.findByText('Amp', { selector: 'strong' })).closest(
      'li',
    ) as HTMLElement;
    fireEvent.click(within(amp).getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(refused.mock.calls.some(([path]) => path === '/api/agents')).toBe(true),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText('Coding now uses the default.')).toBeNull();
    expect(f.data.agents.file?.added).toEqual(['amp']);
  });

  it('edits contained assignments and the default without dropping the level', async () => {
    const f = fixture();
    f.data.contained = true;
    mount(f.fetch);
    await openAgents();
    const panel = screen.getByRole('complementary', { name: 'Your agent' });
    expect(within(panel).queryByText(/The same agent codes and validates/)).toBeNull();
    expect(
      screen.getAllByText('Same agent as Coding. A different one gives a second look.'),
    ).toHaveLength(1);
    expect(screen.getAllByText('Signed in')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/own plan|own key|plan or key/);
    fireEvent.change(screen.getByRole('combobox', { name: 'Coding' }), {
      target: { value: 'claude' },
    });
    await waitFor(() => expect(f.data.agents.file?.work.coding).toBe('claude'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Coding' }), { target: { value: '' } });
    await waitFor(() => expect(f.data.agents.file?.work).not.toHaveProperty('coding'));
    fireEvent.click(screen.getByRole('button', { name: 'Make default' }));
    await waitFor(() => expect(f.data.agents.file?.default).toBe('codex'));
    expect(f.data.agents.file?.level).toBe('review');
    expect(f.data.agents.file?.work.validation).toBe('codex');
    expect(
      f.fetch.mock.calls
        .filter(([path]) => path === '/api/agents')
        .map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([
      { role: 'coding', agent: 'claude' },
      { role: 'coding', agent: null },
      { role: 'loop', agent: 'codex' },
    ]);
  });

  it('shows a chat read failure without replacing the draft', async () => {
    const f = fixture();
    f.data.chats = [chat()];
    mount(f.fetch);
    expect(await screen.findByText(/isn't answering/)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: /^About:/ })).toBeTruthy();
  });
});

describe('pure agent mappers and actions', () => {
  it.each(['en', 'es'])('labels a saved Codex default in setup in the footer (%s)', (locale) => {
    const copy = structuredClone(state);
    copy.agents.file = { default: 'codex', work: {}, level: 'guide' };
    copy.agents.found = [{ id: 'codex', state: 'setup' }];
    const before = structuredClone(copy);
    const words = createI18n({ catalogs: [studioCatalog] });
    const t = (key: string, values?: Record<string, unknown>) => words.t(locale, key, values);
    const name = t('studio.loop.agents.setupFirst', { name: 'Codex' });
    expect(footLine(copy, t)).toMatchObject({
      name,
      line: `${name} · ${t('studio.loop.role.coding')} · ${name} · ${t('studio.loop.role.validation')}`,
    });
    copy.agents.file.work.coding = 'opencode';
    expect(footLine(copy, t).line).toContain(name);
    delete copy.agents.file.work.coding;
    expect(copy).toEqual(before);
  });

  it('preserves setup states and saved assignments while the effective work falls back', () => {
    const copy = structuredClone(state);
    copy.agents.found = copy.agents.found.map((agent) =>
      agent.id === 'codex' ? { ...agent, state: 'setup' } : agent,
    );
    expect(agentRows(copy).find((agent) => agent.id === 'codex')).toMatchObject({
      state: 'setup',
      job: 'codes',
    });
    expect(roleRows(copy).find((role) => role.id === 'coding')?.who).toBe('codex');
    expect(footLine(copy).line).toContain('Claude Code');
    expect(copy.agents.file?.work.coding).toBe('codex');
  });

  it('maps real names and roles without mutation or an inferred authentication type', () => {
    const copy = structuredClone(state);
    expect(agentRows(copy)).toEqual([
      {
        id: 'claude',
        name: 'Claude Code',
        by: 'Anthropic',
        state: 'ready',
        job: 'default',
        label: 'tested',
        unfenced: false,
        asks: 'reliably',
      },
      {
        id: 'codex',
        name: 'Codex',
        by: 'OpenAI',
        state: 'ready',
        job: 'codes',
        label: 'tested',
        unfenced: false,
        asks: 'reliably',
      },
      {
        id: 'opencode',
        name: 'OpenCode',
        by: 'Anomaly',
        state: 'signin',
        label: 'untested',
        unfenced: false,
        asks: 'reliably',
      },
    ]);
    expect(roleRows(copy).find((row) => row.id === 'coding')?.who).toBe('codex');
    expect(footLine(copy).line).toContain('Codex');
    expect(copy).toEqual(state);
    copy.agents.file = null;
    expect(footLine(copy).name).toBe('Claude Code');
    expect(roleRows(copy).every((row) => row.who === undefined)).toBe(true);
  });

  it('lists the three direct agents always, then only the added ones', () => {
    const copy: StudioState = structuredClone(state);
    copy.agents.found = [
      { id: 'claude', state: 'ready' },
      { id: 'amp', state: 'ready' },
      { id: 'goose', state: 'ready' },
    ];
    copy.agents.file = { default: 'claude', work: {}, level: 'guide', added: ['goose', 'kiro'] };
    expect(agentRows(copy).map(({ id, state, added }) => [id, state, !!added])).toEqual([
      ['claude', 'ready', false],
      ['codex', 'missing', false],
      ['opencode', 'missing', false],
      ['goose', 'ready', true],
      ['kiro', 'missing', true],
    ]);
    // A default that is neither direct nor added follows them.
    copy.agents.file = { ...copy.agents.file, default: 'amp', added: ['goose'] };
    expect(agentRows(copy).map(({ id }) => id)).toEqual([
      'claude',
      'codex',
      'opencode',
      'goose',
      'amp',
    ]);
  });

  it('filters a different page or change, with no same-agent warning in the panel', () => {
    const copy = structuredClone(state);
    copy.agents.file = {
      default: 'claude',
      work: { coding: 'opencode', validation: 'claude' },
      level: 'guide',
    };
    expect(panelFor(copy, 'agents').messages).toEqual([]);
    copy.agents.file.work.coding = 'codex';
    expect(panelFor(copy, 'agents').messages).toEqual([]);
    const current = chat();
    current.change = 'C-001';
    current.messages.push(message('agent', 'Only this change'));
    expect(panelFor({ ...copy, chat: current }, 'brief').messages).toEqual([]);
    expect(panelFor({ ...copy, chat: current }, 'brief', 'C-001').messages[0]?.text).toBe(
      'Only this change',
    );
    expect(panelFor({ ...copy, chat: current }, 'plan', 'C-001').messages).toEqual([]);
    expect(newChatFor('build', 'C-001')).toEqual({
      page: 'build',
      work: 'coding',
      change: 'C-001',
    });
  });

  it('opens the loop chat of the page for any selected change, unless the change has its own chat', () => {
    const loop = { ...chat('loop', 'work'), title: 'work', work: 'loop' as const };
    const own = { ...chat('own', 'work'), title: 'work', work: 'fixes' as const, change: 'C-001' };
    const copy = { ...structuredClone(state), chats: [loop, own] };
    expect(openChatFor(copy, 'work')?.id).toBe('loop');
    expect(openChatFor(copy, 'work', 'C-002')?.id).toBe('loop');
    expect(openChatFor(copy, 'work', 'C-001')?.id).toBe('own');
    expect(openChatFor({ ...copy, chats: [own] }, 'work', 'C-002')).toBeUndefined();
    // A page's change-less chat of another kind is not the loop chat: Build's stays unopened.
    const stray = { ...chat('stray', 'build'), title: 'build', work: 'coding' as const };
    expect(openChatFor({ ...copy, chats: [stray] }, 'build', 'C-002')).toBeUndefined();
  });

  it('sends, creates and stops chats through the existing routes', async () => {
    const post = vi.fn(async () => chat());
    const actions = studioActions(post);
    expect(await actions.newChat({ page: 'brief', work: 'loop' })).toEqual(chat());
    await actions.send('chat-1', 'Hello');
    actions.stop('chat-1');
    actions.setAgents({ role: 'coding', agent: 'codex' });
    expect(post.mock.calls).toEqual([
      ['/api/chats', { page: 'brief', work: 'loop' }],
      ['/api/chats/chat-1/send', { text: 'Hello' }],
      ['/api/chats/chat-1/stop', {}],
      ['/api/agents', { role: 'coding', agent: 'codex' }],
    ]);
  });
});
