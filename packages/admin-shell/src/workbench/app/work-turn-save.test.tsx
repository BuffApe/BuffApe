import type { Chat } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { at, LoopLocale, loopFacts } from './test/loop-fixture.tsx';

it.each([
  ['en', 'Choose', '5 files are not saved in this change.', 'Save this step'],
  ['es', 'Elegir', '5 archivos siguen sin guardar en este cambio.', 'Guardar este paso'],
])(
  'shows the turn-end count in the Work chat and uses Save in %s',
  async (locale, choose, notice, label) => {
    const state = loopFacts();
    const chat: Chat = {
      id: 'coding',
      title: 'work',
      page: 'work',
      work: 'coding',
      change: 'C-001',
      agent: 'codex',
      state: 'idle',
      messages: [
        { from: 'you', text: 'Build it', at },
        { from: 'system', text: '', at, end: { seconds: 6, unsaved: { count: 5 } } },
      ],
    };
    state.chats = [chat];
    const save = vi.fn(async (_body: unknown) => {
      delete chat.messages[1]?.end?.unsaved;
      return Response.json({ ok: true, count: 0 });
    });
    const fetch = vi.fn(async (path: string, init?: RequestInit) =>
      path === '/api/save'
        ? save(JSON.parse(String(init?.body)))
        : Response.json(path === '/api/studio' ? state : chat),
    );
    window.history.replaceState(null, '', '#/work');
    render(
      <LoopLocale locale={locale}>
        <StudioApp
          token="test"
          fetch={fetch as typeof globalThis.fetch}
          every={100_000}
          dark={false}
          onDark={() => {}}
        />
      </LoopLocale>,
    );
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${choose} C-001 `) }));
    expect(await screen.findByText(notice)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(screen.queryByText(notice)).toBeNull());
    expect(save).toHaveBeenCalledExactlyOnceWith({ step: 'build', change: 'C-001' });
    expect(screen.queryByRole('button', { name: label })).toBeNull();
  },
);
