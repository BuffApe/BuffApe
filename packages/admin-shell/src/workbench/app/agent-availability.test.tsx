import type { AgentsFile, FoundAgent, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { type Notice, studioPost } from './studio-post.ts';
import { useStudio } from './useStudio.ts';

function mount(
  locale: string,
  state: 'missing' | 'setup' | 'ready' | 'signin' = 'missing',
  own?: { found: FoundAgent[]; file: AgentsFile },
) {
  const data: StudioState = {
    product: { name: 'Notes', branch: 'main' },
    contained: true,
    agents: own ?? {
      file: { default: 'codex', work: { coding: 'codex' }, level: 'guide' },
      found: [{ id: 'codex', state }],
    },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    runs: {},
    seeds: [],
  };
  const post = vi.fn<(...args: unknown[]) => Promise<unknown>>();
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  function Page() {
    const [found, setFound] = useState(data.agents.found);
    const actions = studioActions(
      post,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      setFound,
    );
    return (
      <StudioPages
        state={{ ...data, agents: { ...data.agents, found } }}
        page="agents"
        actions={actions}
      />
    );
  }
  render(
    <I18nProvider translator={translator}>
      <Page />
    </I18nProvider>,
  );
  const w = (key: string, values?: Record<string, unknown>) =>
    translator.t(locale, `studio.loop.agents.${key}`, values);
  return {
    post,
    data,
    w,
    pending: translator.t(locale, 'studio.loop.availability.pending'),
    failed: translator.t(locale, 'studio.loop.availability.failed'),
  };
}

const row = (name: string) =>
  screen.getByText(name, { selector: 'strong' }).closest('li') as HTMLElement;

it('releases a manual check joined to a stalled automatic check and ignores its late reply', async () => {
  vi.useFakeTimers();
  try {
    const { w, post, failed, pending } = mount('en');
    let finish!: (value: unknown) => void;
    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.focus(screen.getByRole('combobox', { name: 'Coding' }));
    fireEvent.click(within(row('Codex')).getByRole('button', { name: w('install') }));
    const check = screen.getByRole('button', { name: w('sheet.check') });
    fireEvent.click(check);
    expect(screen.getByText(pending)).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    const signal = post.mock.calls[0]?.[2] as AbortSignal;

    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText(failed)).toBeTruthy();
    expect(signal.aborted).toBe(true);
    expect(check).toHaveProperty('disabled', false);
    expect(screen.getByRole('combobox', { name: 'Coding' })).toHaveProperty('disabled', false);

    post.mockResolvedValueOnce({ found: [{ id: 'codex', state: 'ready' }] });
    await act(async () => fireEvent.click(check));
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]?.[2]).not.toBe(signal);
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => finish({ found: [{ id: 'codex', state: 'missing' }] }));
    expect(within(row('Codex')).getByText(w('state.ready'))).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it('applies the later check reply after a poll repeats cached availability, then accepts the next poll', async () => {
  vi.useFakeTimers();
  try {
    const data: StudioState = {
      product: { name: 'Notes', branch: 'main' },
      contained: true,
      agents: { file: null, found: [{ id: 'codex', state: 'missing' }] },
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      runs: {},
      seeds: [],
    };
    let finish!: (response: Response) => void;
    const fetch = vi.fn(async (path: string) => {
      if (path === '/api/studio') return Response.json(data);
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
    const w = (key: string) => translator.t('en', `studio.loop.agents.${key}`);
    function Page() {
      const { state, actions } = useStudio({
        token: 'test',
        fetch: fetch as typeof globalThis.fetch,
        every: 1000,
        dark: false,
        onDark() {},
      });
      return state && <StudioPages state={state} page="agents" actions={actions} />;
    }
    render(
      <I18nProvider translator={translator}>
        <Page />
      </I18nProvider>,
    );
    await act(async () => vi.advanceTimersByTimeAsync(0));
    fireEvent.focus(screen.getByRole('combobox', { name: 'Coding' }));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(fetch.mock.calls.filter(([path]) => path === '/api/studio')).toHaveLength(2);
    expect(within(row('Codex')).getByText(w('state.missing'))).toBeTruthy();

    await act(async () => finish(Response.json({ found: [{ id: 'codex', state: 'ready' }] })));
    expect(within(row('Codex')).getByText(w('state.ready'))).toBeTruthy();

    data.agents.found = [{ id: 'codex', state: 'signin' }];
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(within(row('Codex')).getByText(w('state.signin'))).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it('leaves a coding request notice in place while checking agents', async () => {
  const fetch = vi
    .fn<() => Promise<Response>>()
    .mockRejectedValueOnce(new Error('send interrupted'))
    .mockRejectedValueOnce(new Error('check interrupted'))
    .mockResolvedValueOnce(Response.json({ error: 'check unavailable' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ found: [{ id: 'codex', state: 'ready' }] }));
  const read = vi.fn(async () => {});
  const trouble = vi.fn();
  let notice: Notice | undefined;
  const post = studioPost(
    fetch,
    {},
    read,
    (update) => {
      notice = update(notice);
    },
    trouble,
    'Offline',
    'no answer yet',
  );
  await post('/api/chats/coding/send', { text: 'Build Notes' });
  expect(notice).toEqual({ text: 'Offline', chat: 'coding' });
  const { checkAgents } = studioActions(post);
  await expect(checkAgents?.()).resolves.toBeUndefined();
  await expect(checkAgents?.()).resolves.toBeUndefined();
  await expect(checkAgents?.()).resolves.toEqual([{ id: 'codex', state: 'ready' }]);
  expect(notice).toEqual({ text: 'Offline', chat: 'coding' });
  expect(read).not.toHaveBeenCalled();
  expect(trouble).not.toHaveBeenCalled();
});

describe.each(['en', 'es'])('%s agent setup sheet', (locale) => {
  it('opens install steps for a missing agent, with a sign-in step and the Windows line', () => {
    const { w, post } = mount(locale);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(row('Codex')).getByRole('button', { name: w('install') }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText(w('sheet.install', { name: 'Codex' }))).toBeTruthy();
    // The table's install command and sign-in, shown as code; the studio runs neither.
    expect(within(sheet).getByText('npm install -g @openai/codex')).toBeTruthy();
    expect(within(sheet).getByText(w('sheet.signinRun'))).toBeTruthy();
    expect(within(sheet).getByText('codex login')).toBeTruthy();
    expect(within(sheet).getByText(w('sheet.back'))).toBeTruthy();
    expect(within(sheet).getByText(w('sheet.never'))).toBeTruthy();
    expect(within(sheet).getByRole('status').textContent).toBe('');
    expect(within(sheet).getByRole('button', { name: w('sheet.check') })).toHaveProperty(
      'disabled',
      false,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('opens sign-in steps for a signed-out agent: no sign-in step and no Windows line', () => {
    const { w } = mount(locale, 'signin');
    fireEvent.click(within(row('Codex')).getByRole('button', { name: w('signIn') }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText(w('sheet.signin', { name: 'Codex' }))).toBeTruthy();
    expect(within(sheet).getByText('codex login')).toBeTruthy();
    expect(within(sheet).queryByText('npm install -g @openai/codex')).toBeNull();
    expect(within(sheet).queryByText(w('sheet.signinRun'))).toBeNull();
    expect(within(sheet).getByText(w('sheet.back'))).toBeTruthy();
  });

  it('shows no route buttons, desktop report or top recheck card', () => {
    mount(locale);
    expect(document.body.textContent).not.toMatch(/WSL alternative|Review WSL|desktop app/i);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('blocks role choices while checking, keeps saved choices on failure, then says not yet and closes when ready', async () => {
    const { w, post, data, pending, failed } = mount(locale);
    fireEvent.click(within(row('Codex')).getByRole('button', { name: w('install') }));
    let finish: (value: unknown) => void = () => {};
    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(screen.getByRole('button', { name: w('sheet.check') }));
    expect(within(screen.getByRole('dialog')).getByText(pending)).toBeTruthy();
    for (const select of screen.getAllByRole('combobox'))
      expect(select).toHaveProperty('disabled', true);
    finish(undefined);
    await screen.findByText(failed);
    expect(data.agents.file?.work.coding).toBe('codex');
    post.mockResolvedValueOnce({ found: [{ id: 'codex', state: 'setup' }] });
    fireEvent.click(screen.getByRole('button', { name: w('sheet.check') }));
    await screen.findByText(w('sheet.notYet', { name: 'Codex' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    post.mockResolvedValueOnce({ found: [{ id: 'codex', state: 'ready' }] });
    fireEvent.click(screen.getByRole('button', { name: w('sheet.check') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(row('Codex')).getByText(w('state.ready'))).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(3);
    expect(
      post.mock.calls.every(
        ([path, body]) => path === '/api/agents/check' && JSON.stringify(body) === '{}',
      ),
    ).toBe(true);
  });

  it('treats a thrown check as failed and reopening starts clean', async () => {
    const { w, post, failed } = mount(locale);
    fireEvent.click(within(row('Codex')).getByRole('button', { name: w('install') }));
    post.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: w('sheet.check') }));
    await screen.findByText(failed);
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button')[0] as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(row('Codex')).getByRole('button', { name: w('install') }));
    expect(screen.queryByText(failed)).toBeNull();
  });

  it('keeps what discovery found while a check runs and after it fails', async () => {
    const { w, post, failed } = mount(locale, 'missing', {
      file: { default: 'claude', work: {}, level: 'guide', added: ['vibe'] },
      found: [
        { id: 'claude', state: 'ready' },
        { id: 'codex', state: 'missing' },
        { id: 'opencode', state: 'ready' },
        { id: 'vibe', state: 'soon' },
      ],
    });
    // An added agent discovery still calls "soon" keeps its row and its state.
    const facts = () => [
      screen.queryAllByText(w('state.missing')).length,
      screen.queryAllByText(w('state.ready')).length,
      screen.queryAllByText(w('state.soon')).length,
    ];
    expect(facts()).toEqual([1, 2, 1]);
    fireEvent.click(within(row('Codex')).getByRole('button', { name: w('install') }));
    post.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: w('sheet.check') }));
    await screen.findByText(failed);
    expect(facts()).toEqual([1, 2, 1]);
  });

  it('lets a signed-out agent be chosen, as the page offers it', () => {
    const { post } = mount(locale, 'ready', {
      file: { default: 'codex', work: {}, level: 'guide' },
      found: [
        { id: 'claude', state: 'signin' },
        { id: 'codex', state: 'ready' },
      ],
    });
    fireEvent.change(
      screen.getByRole('combobox', { name: locale === 'en' ? 'Coding' : 'Programación' }),
      { target: { value: 'claude' } },
    );
    expect(post).toHaveBeenCalledWith('/api/agents', {
      role: 'coding',
      agent: 'claude',
    });
    expect(post).toHaveBeenCalledWith('/api/agents/check', {}, expect.any(AbortSignal));
  });

  it('finds a newly installed agent when opening a role choice', async () => {
    const { post } = mount(locale, 'missing', {
      file: { default: 'claude', work: {}, level: 'guide' },
      found: [
        { id: 'claude', state: 'ready' },
        { id: 'codex', state: 'missing' },
      ],
    });
    const select = screen.getByRole('combobox', {
      name: locale === 'en' ? 'Coding' : 'Programación',
    });
    const choice = within(select);
    expect(choice.queryByRole('option', { name: 'Codex' })).toBeNull();
    post.mockResolvedValueOnce({
      found: [
        { id: 'claude', state: 'ready' },
        { id: 'codex', state: 'ready' },
      ],
    });
    fireEvent.focus(select);
    expect(await choice.findByRole('option', { name: 'Codex' })).toBeTruthy();
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/agents/check', {}, expect.any(AbortSignal));
  });

  it('says on the Final validation row when validation and coding are the same agent', () => {
    const { w } = mount(locale, 'ready');
    expect(screen.getAllByText(w('same'))).toHaveLength(1);
  });

  it('does not offer a not-ready agent in the role choices', () => {
    mount(locale, 'setup');
    for (const select of screen.getAllByRole('combobox'))
      expect(within(select).queryByRole('option', { name: 'Codex' })).toBeNull();
  });
});
