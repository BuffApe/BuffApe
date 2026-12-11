// The audited buttons that start server work, each with its POST held: busy right after the press,
// a second press sends nothing, and the button comes back (or the page moves on) once it settles.
import type { StudioState } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioActions } from './actions.ts';
import type { SnapshotReply } from './prototype-snapshot.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';

function gate() {
  let open!: () => void;
  const shut = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { shut, open };
}

/** Whether the press still shows: a button that left the page has given its press back. */
const busy = (button: HTMLElement) => button.isConnected && button.hasAttribute('aria-busy');
/** Right after a press: the button is busy, or the page already moved on to the work's own view. */
const shows = (button: HTMLElement) => !button.isConnected || busy(button);

afterEach(() => {
  window.history.replaceState(null, '', window.location.pathname);
});

interface AppRow {
  name: string;
  hash: string;
  door: string;
  facts?: (state: StudioState) => void;
  /** Gets the page ready and returns the button to press. */
  ready: () => Promise<HTMLElement>;
}

const appRows: AppRow[] = [
  {
    name: 'Start the brief',
    hash: '',
    door: '/api/chats',
    facts: (state) => {
      if (state.plan) state.plan.brief = { sections: { 'The idea': '  ' } };
    },
    ready: async () => {
      await screen.findByRole('heading', { name: 'What are we building?' });
      fireEvent.change(screen.getByRole('textbox', { name: 'Your idea' }), {
        target: { value: 'Collect notes in one place' },
      });
      return screen.getByRole('button', { name: 'Start the brief' });
    },
  },
  {
    name: 'Catch up',
    hash: '#/prototype',
    door: '/api/worktree',
    facts: (state) => {
      if (state.work?.worktrees[0]) state.work.worktrees[0].behind = 2;
    },
    ready: () => screen.findByRole('button', { name: 'Catch up' }),
  },
  {
    name: 'Restart the dev server',
    hash: '#/dev',
    door: '/api/stack',
    ready: () => screen.findByRole('button', { name: 'Start' }),
  },
  {
    name: 'Add agent',
    hash: '#/agents',
    door: '/api/agents',
    ready: async () => {
      fireEvent.change(await screen.findByRole('combobox', { name: 'Add an agent' }), {
        target: { value: 'goose' },
      });
      return screen.getByRole('button', { name: 'Add' });
    },
  },
  {
    name: 'Add agent, confirmed after its warning',
    hash: '#/agents',
    door: '/api/agents',
    ready: async () => {
      fireEvent.change(await screen.findByRole('combobox', { name: 'Add an agent' }), {
        target: { value: 'amp' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      return within(await screen.findByRole('dialog')).getByRole('button', { name: 'Add' });
    },
  },
  {
    name: 'Make default',
    hash: '#/agents',
    door: '/api/agents',
    // Outside a container only Claude may run the loop; inside one, Codex may too.
    facts: (state) => {
      state.contained = true;
    },
    ready: async () => {
      const codex = (await screen.findByText('Codex', { selector: 'strong' })).closest('li');
      if (!codex) throw new Error('Missing the Codex row');
      return within(codex).getByRole('button', { name: 'Make default' });
    },
  },
];

describe('in the studio', () => {
  it.each(appRows)('$name', async (row) => {
    window.history.replaceState(null, '', `${window.location.pathname}${row.hash}`);
    const state = loopFacts();
    row.facts?.(state);
    const api = loopApi(state);
    const held = gate();
    const posts: string[] = [];
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') posts.push(path);
      if (init?.method === 'POST' && path === row.door) await held.shut;
      if (['/api/agents', '/api/stack', '/api/worktree'].includes(path))
        return Response.json({ ok: true });
      return api.fetch(path, init);
    });
    render(
      <LoopLocale>
        <StudioApp
          token="local"
          dark={false}
          onDark={vi.fn()}
          fetch={fetch as typeof globalThis.fetch}
          every={60000}
        />
      </LoopLocale>,
    );
    const button = await row.ready();
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    await act(async () => {
      await Promise.resolve();
    });
    expect(posts.filter((path) => path === row.door)).toHaveLength(1);
    expect(busy(button)).toBe(true);
    held.open();
    await waitFor(() => expect(busy(button)).toBe(false));
    expect(posts.filter((path) => path === row.door)).toHaveLength(1);
  });
});

const source = { change: 'C-001', checkout: 'sample/notes', commit: 'a'.repeat(40), dirty: false };

const snapshotRows: {
  name: string;
  reply: SnapshotReply;
  held: (path: string, body: unknown) => boolean;
}[] = [
  {
    name: 'Stop snapshot',
    reply: { status: 'running', source },
    held: (path, body) =>
      path === '/api/prototype/snapshot' && (body as { action?: string }).action === 'stop',
  },
];

describe('on the prototype', () => {
  it.each(snapshotRows)('$name', async (row) => {
    const held = gate();
    const sent: string[] = [];
    const post = vi.fn(async (path: string, body: unknown) => {
      if (row.held(path, body)) {
        sent.push(path);
        await held.shut;
      }
      if (path === '/api/prototype/snapshot') return row.reply;
      return { ok: false, candidates: [], preview: [], fingerprint: 'f' };
    });
    const actions = studioActions(post);
    render(
      <LoopLocale>
        <ServedPrototype state={loopFacts()} actions={actions} every={25} />
      </LoopLocale>,
    );
    const button = await screen.findByRole('button', { name: row.name });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(shows(button)).toBe(true);
    fireEvent.click(button);
    await act(async () => {
      await Promise.resolve();
    });
    expect(sent).toHaveLength(1);
    held.open();
    await waitFor(() => expect(busy(button)).toBe(false));
    expect(sent).toHaveLength(1);
  });

  // Save gives way to its file list in the press's own render, so a second press after a render
  // would find no button. Both presses land in one batch instead, before any render, on the button.
  // Two guards stand behind it, the press's own and the save's lock; this row proves their sum: one
  // POST. Busy and release are not checked here: the button leaves the page in that same render.
  it('Save this step: two quick presses send one POST /api/save', async () => {
    const held = gate();
    const saves: unknown[] = [];
    const post = vi.fn(async (path: string, body: unknown) => {
      if (path === '/api/save') {
        saves.push(body);
        await held.shut;
      }
      if (path === '/api/prototype/snapshot')
        return { status: 'passed', source, proof: source, recordable: false };
      return { ok: false, candidates: [], preview: [], fingerprint: 'f' };
    });
    render(
      <LoopLocale>
        <ServedPrototype state={loopFacts()} actions={studioActions(post)} every={25} />
      </LoopLocale>,
    );
    const button = await screen.findByRole('button', { name: 'Save this step' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    let there = false;
    act(() => {
      fireEvent.click(button);
      there = button.isConnected;
      fireEvent.click(button);
    });
    expect(there).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(saves).toHaveLength(1);
    held.open();
    await act(async () => {
      await Promise.resolve();
    });
    expect(saves).toHaveLength(1);
  });
});
