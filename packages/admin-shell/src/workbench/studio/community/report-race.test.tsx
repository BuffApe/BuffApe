import type { ReportDraft } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { HeartLink } from './heart-api.ts';
import { ReportFlag } from './ReportFlag.tsx';

// The sheet's race sequences (C9), against a fake server that works like the real one: a send reads
// the draft file at once, a redraft replaces it. Nothing goes without Send; a removed line never goes.
const BASE: ReportDraft['details'] = [
  { key: 'version', value: '0.8.47 · latest', removed: false },
  { key: 'agent', value: 'claude', removed: false },
  { key: 'log', value: 'LOG LINE', removed: false },
];

function server({ sendDelay = 0, draftDelay = 0, failAt = 0 } = {}) {
  const disk = new Map<string, ReportDraft>();
  const sentBodies: ReportDraft[] = [];
  const calls: { path: string; body?: Record<string, unknown> }[] = [];
  let n = 0;
  let drafted = 0;
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    if (path === '/api/report') return Response.json({ on: true, discussions: null });
    if (path === '/api/report/discard') {
      disk.delete(body.id);
      return Response.json({});
    }
    if (path === '/api/report/send') {
      // Like report-route.ts: removeDetails, then sendSaved reads the file at once, then posts.
      const saved = disk.get(body.id);
      if (!saved) return Response.json({ error: 'missing' }, { status: 400 });
      const read = {
        ...saved,
        details: saved.details.map((d) =>
          body.removed.includes(d.key) ? { ...d, value: '', removed: true } : d,
        ),
      };
      await new Promise((done) => setTimeout(done, sendDelay));
      sentBodies.push(read);
      disk.delete(body.id);
      return Response.json({ state: 'sent', number: 'R-1', githubUrl: null });
    }
    // draft
    await new Promise((done) => setTimeout(done, draftDelay));
    if (++drafted === failAt) return Response.json({ error: 'x' }, { status: 500 });
    const id = `d${++n}`;
    const draft: ReportDraft = {
      id,
      at: '2026-12-12T10:00:00.000Z',
      kind: body.kind,
      what: body.what,
      details: [
        ...BASE.map((d) => (body.removed.includes(d.key) ? { ...d, value: '', removed: true } : d)),
        ...(body.lastTurn
          ? [{ key: 'turn' as const, value: 'asked: hi\n\nanswered: yo', removed: false }]
          : []),
      ],
      file: `.ape/reports/${id}.json`,
    };
    disk.set(id, draft);
    if (body.replaces) disk.delete(body.replaces);
    return Response.json(draft, { status: 201 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, disk, sentBodies, calls };
}

const show = (fetch: typeof globalThis.fetch) =>
  render(
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
      <HeartLink value={{ token: 't', fetch }}>
        <ReportFlag />
      </HeartLink>
    </I18nProvider>,
  );
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const open = async (fake: ReturnType<typeof server>) => {
  show(fake.fetch);
  fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
  await screen.findByText('Details (3)');
  fireEvent.click(screen.getByText('Details (3)'));
  type('What happened?', 'a');
  type('What did you expect?', 'b');
};
const sendButton = () => screen.getByRole('button', { name: 'Send' });

beforeEach(() => {
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getDisplayMedia: vi.fn(async () => Promise.reject(new Error('no'))) },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sends = (fake: ReturnType<typeof server>) =>
  fake.calls.filter((c) => c.path === '/api/report/send').length;
const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));
const sentValue = (fake: ReturnType<typeof server>, key: string) =>
  fake.sentBodies[0]?.details.find((d) => d.key === key && !d.removed)?.value;

describe('the report sheet under quick clicks', () => {
  it('a triple click on Send sends once', async () => {
    const fake = server({ draftDelay: 20 });
    await open(fake);
    for (let i = 0; i < 3; i++) fireEvent.click(sendButton());
    await screen.findByText(/R-1/);
    expect(sends(fake)).toBe(1);
  });

  it('remove a line, then Send at once: the line never goes', async () => {
    const fake = server({ draftDelay: 20 });
    await open(fake);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Server log' }));
    fireEvent.click(sendButton());
    await wait(150);
    expect(sentValue(fake, 'log')).toBeUndefined();
  });

  it('remove, tick or cancel while a send is on its way: the sheet is locked', async () => {
    const fake = server({ sendDelay: 60 });
    await open(fake);
    fireEvent.click(sendButton());
    await waitFor(() => expect(sends(fake)).toBe(1));
    const draftsBefore = fake.calls.filter((c) => c.path === '/api/report/draft').length;
    fireEvent.click(screen.getByRole('button', { name: 'Remove Server log' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Include the last agent turn' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByText(/R-1/);
    expect(fake.calls.filter((c) => c.path === '/api/report/draft')).toHaveLength(draftsBefore);
    expect(fake.calls.some((c) => c.path === '/api/report/discard')).toBe(false);
    expect(sentValue(fake, 'log')).toBe('LOG LINE');
    expect(fake.disk.size).toBe(0);
  });

  it('tick the turn, then Send at once: nothing goes until the turn is shown', async () => {
    const fake = server({ draftDelay: 20 });
    await open(fake);
    fireEvent.click(screen.getByRole('switch', { name: 'Include the last agent turn' }));
    fireEvent.click(sendButton());
    await wait(200);
    if (fake.sentBodies[0]) expect(screen.queryByText('yo')).toBeTruthy();
    else expect(screen.getByText(/changed/)).toBeTruthy();
  });

  it('untick the turn, then Send at once: the turn never goes', async () => {
    const fake = server({ draftDelay: 20 });
    await open(fake);
    const turn = screen.getByRole('switch', { name: 'Include the last agent turn' });
    fireEvent.click(turn);
    await screen.findByText('yo');
    fireEvent.click(turn);
    fireEvent.click(sendButton());
    await wait(200);
    expect(sentValue(fake, 'turn')).toBeUndefined();
  });

  it('a removal whose redraft failed, then Send: the line never goes, and no file keeps it', async () => {
    const fake = server({ draftDelay: 5, failAt: 2 });
    await open(fake);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Server log' }));
    await wait(50);
    fireEvent.click(sendButton());
    await wait(200);
    expect(sentValue(fake, 'log')).toBeUndefined();
    for (const draft of fake.disk.values())
      expect(draft.details.find((d) => d.key === 'log')?.value).toBe('');
  });
});
