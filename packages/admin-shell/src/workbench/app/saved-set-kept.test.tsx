import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { type SaveResult, studioActions } from './actions.ts';
import type { SnapshotReply } from './prototype-snapshot.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

const source = { change: 'C-001', checkout: 'sample/notes', commit: 'a'.repeat(40), dirty: false };
const path = 'prototype/snapshots/aaaaaaa/report.json';

/** The studio polls its state every second: each poll hands the page a fresh state object, and the app's state can flip between polls. */
function mount(saves: SaveResult[]) {
  const reply: SnapshotReply = { status: 'passed', source, proof: source, recordable: false };
  const post = vi.fn(async (url: string) =>
    url === '/api/prototype/snapshot' ? reply : (saves.shift() ?? { ok: true, files: [] }),
  );
  const actions = studioActions(post, undefined, async () => true);
  let tick = 0;
  const view = () => {
    const state = loopFacts();
    state.stack = {
      state: tick % 2 ? 'starting' : 'running',
      app: 'https://app.example.test',
      admin: '',
      api: '',
    };
    state.appUrl = 'https://app.example.test';
    state.runs.verify = { state: 'passed', output: `Checks passed ${tick}` };
    return (
      <LoopLocale locale="en">
        <ServedPrototype state={state} actions={actions} every={25} />
      </LoopLocale>
    );
  };
  const rendered = render(view());
  return {
    ...rendered,
    post,
    poll: () => {
      tick++;
      rendered.rerender(view());
    },
  };
}

describe('42b the reviewed file set survives the per-second poll', () => {
  it('keeps the same "Save this reviewed set" button and ticked files while the file set is unchanged and the app flips between starting and running', async () => {
    const f = mount([
      { ok: false, candidates: [path], preview: [], fingerprint: 'initial' },
      { ok: false, preview: [path], fingerprint: 'reviewed' },
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'Save this step' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: path }));
    fireEvent.click(screen.getByRole('button', { name: 'I reviewed this file set' }));
    const confirm = await screen.findByRole('button', { name: 'Save this reviewed set' });
    for (let i = 0; i < 4; i++) {
      await act(async () => {
        f.poll();
        await new Promise((resolve) => setTimeout(resolve, 40));
      });
      expect(screen.getByRole('button', { name: 'Save this reviewed set' })).toBe(confirm);
      expect(screen.getByRole('checkbox', { name: path })).toHaveProperty('checked', true);
    }
    f.unmount();
  });
});
