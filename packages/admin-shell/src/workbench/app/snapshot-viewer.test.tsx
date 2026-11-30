import type { Viewer } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { workbenchCatalog } from '../catalog.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

const waiting = {
  change: 'C-001',
  head: 'a'.repeat(40),
  kind: 'waiting' as const,
  at: '2026-11-12T10:00:00.000Z',
  detail: 'Waiting for the host to merge.',
};
const reviewer: Viewer = { name: 'Rae', role: 'reviewer', rights: ['comment', 'build'] };

afterEach(() => {
  window.location.hash = '';
});

/** The real studio on Prototype, polling fast; the snapshot route answers as `snapshot` says. */
function studio(locale: string, snapshot: () => Response, viewer?: Viewer) {
  const facts = loopFacts();
  if (facts.work) facts.work.merges = [waiting];
  if (viewer) facts.viewer = viewer;
  const fetch = vi.fn(async (path: string) =>
    path === '/api/studio'
      ? Response.json(facts)
      : path === '/api/prototype/snapshot'
        ? snapshot()
        : Response.json({}, { status: 404 }),
  );
  window.location.hash = '#/prototype';
  const view = render(
    <LoopLocale locale={locale}>
      <StudioApp
        token="local"
        dark={false}
        onDark={vi.fn()}
        fetch={fetch as unknown as typeof globalThis.fetch}
        every={20}
      />
    </LoopLocale>,
  );
  const reads = () => fetch.mock.calls.filter(([path]) => path === '/api/prototype/snapshot');
  const polls = () => fetch.mock.calls.filter(([path]) => path === '/api/studio');
  return { view, reads, polls };
}

describe.each(['en', 'es'])('%s: a snapshot read the studio refuses', (locale) => {
  const t = createI18n({
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
    locale,
  }).forLocale(locale);
  const unavailable = t('studio.loop.snapshot.status.unavailable');
  const banners = [t('workbench.trouble.refused'), t('workbench.trouble.offline')];

  it.each([
    ['private (403)', 403],
    ['unreadable (400)', 400],
  ])('%s raises no page banner and keeps the merge line', async (_name, status) => {
    const error = 'This part of the studio is private.';
    const f = studio(locale, () => Response.json({ error }, { status }));
    await waitFor(() => expect(f.reads().length).toBeGreaterThanOrEqual(3));
    await screen.findByText(unavailable);
    expect(screen.queryByText(error, { exact: false })).toBeNull();
    for (const text of banners) expect(screen.queryByText(text)).toBeNull();
    expect(screen.getByText(waiting.detail)).toBeTruthy();
    f.view.unmount();
  });

  it.each([
    ['own: false', { ...reviewer, own: false }],
    ['no own', reviewer],
  ])('a viewer who is not the seat’s person (%s) never reads it', async (_name, viewer) => {
    const f = studio(locale, () => Response.json({}, { status: 403 }), viewer);
    await waitFor(() => expect(f.polls().length).toBeGreaterThanOrEqual(3));
    await screen.findByText(unavailable);
    expect(f.reads()).toEqual([]);
    for (const text of banners) expect(screen.queryByText(text)).toBeNull();
    expect(screen.getByText(waiting.detail)).toBeTruthy();
    f.view.unmount();
  });
});
