// @vitest-environment node

import type { IncomingMessage } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { studioActions } from './actions.ts';
import type { SnapshotRead } from './prototype-snapshot.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale } from './test/loop-fixture.tsx';

// Load server-only code in Node, outside the browser module graph.
const serverModule = (path: string) => pathToFileURL(resolve('../cli/src', path)).href;
const { saveRoute } = await import(serverModule('commands/ui/save-route.ts'));
const { Stack } = await import(serverModule('commands/ui/stack.ts'));
const { studioState } = await import(serverModule('commands/ui/studio-state.ts'));
const { clearManualSnapshots, manualSnapshotFixture } = await import(
  serverModule('test/manual-snapshot-fixture.ts')
);

afterEach(clearManualSnapshots);
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
};
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
});
beforeAll(() => {
  for (const key of [
    'window',
    'document',
    'navigator',
    'localStorage',
    'HTMLElement',
    'MutationObserver',
  ])
    vi.stubGlobal(key, Reflect.get(dom.window, key));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterAll(() => {
  dom.window.close();
  vi.unstubAllGlobals();
});

it('reads the new saved commit in the mounted panel while refreshed studio facts invalidate a pending read', async () => {
  const f = await manualSnapshotFixture();
  f.put('plan/brief.md', '# The idea\nA notes product.');
  f.put('source.ts', 'export const value = 2;');
  const readState = studioState(
    f.root,
    {
      product: 'Fixture',
      runner: f.runner,
      stack: new Stack(f.root, { app: '', admin: '', api: '' }),
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    },
    async () => [],
  );
  const save = saveRoute(f.root);
  const held: Array<() => void> = [];
  let saving = false;
  let active = 0;
  let peak = 0;
  const actions = studioActions(async (path, body) => {
    if (path === '/api/save') {
      const result = await save.handle({
        req: { headers: {} } as IncomingMessage,
        params: {},
        body: async () => body,
      });
      if ((result.body as { ok: boolean }).ok) saving = true;
      return result.body;
    }
    if (path !== '/api/prototype/snapshot') throw new Error(`Unexpected door: ${path}`);
    active++;
    peak = Math.max(peak, active);
    const answer: SnapshotRead = (await f.call(path, body)).body;
    if (saving) await new Promise<void>((resolve) => held.push(resolve));
    active--;
    return answer;
  });
  const view = (state: Awaited<ReturnType<typeof readState>>) => (
    <LoopLocale>
      <ServedPrototype state={state} actions={actions} every={60_000} />
    </LoopLocale>
  );
  const page = render(view(await readState()));
  const before = f.git('rev-parse', 'HEAD');
  await page.findByText(before);
  fireEvent.click(page.getByRole('button', { name: 'Save this step' }));
  fireEvent.click(
    await page.findByRole('button', { name: 'I reviewed this file set' }, { timeout: 20_000 }),
  );
  fireEvent.click(
    await page.findByRole('button', { name: 'Save this reviewed set' }, { timeout: 20_000 }),
  );
  await waitFor(() => expect(held).toHaveLength(1), { timeout: 20_000 });
  const commit = f.git('rev-parse', 'HEAD');
  expect(commit).not.toBe(before);
  page.rerender(view(await readState()));
  // A refreshed file list queues a fresh source read. Pending is never a read failure.
  expect(page.queryByRole('alert')).toBeNull();
  expect(page.getByText('Loading…')).toBeTruthy();
  await act(async () => held[0]?.());
  await waitFor(() => expect(held).toHaveLength(2));
  expect(page.queryByRole('alert')).toBeNull();
  expect(page.getByText('Loading…')).toBeTruthy();
  saving = false;
  await act(async () => held[1]?.());
  await page.findByText(commit, { selector: 'dd' });
  expect(page.queryByRole('alert')).toBeNull();
  expect(page.getByRole('button', { name: 'Take snapshot' })).toHaveProperty('disabled', false);
  expect(page.getByRole('button', { name: 'Record version' })).toHaveProperty('disabled', true);
  expect(peak).toBe(1);
  expect(f.started).toEqual([]);
  page.unmount();
}, 60_000);
