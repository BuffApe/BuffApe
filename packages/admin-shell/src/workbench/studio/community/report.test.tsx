import type { ReportDraft, ReportResult } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { HeartLink } from './heart-api.ts';
import { ReportFlag } from './ReportFlag.tsx';
import { splitTurn } from './ReportParts.tsx';
import { ReportThis } from './ReportThis.tsx';
import { noteError, studioErrors } from './report-api.ts';
import { boxFrom, pictureFile } from './report-picture.ts';

const DETAILS: ReportDraft['details'] = [
  { key: 'version', value: '0.8.47 · latest', removed: false },
  { key: 'agent', value: 'claude · signed in: unknown', removed: false },
  { key: 'log', value: 'LOG LINE', removed: false },
];

/** A fake studio server: records each call; `changed` makes the next draft differ once. */
function server({
  on = true,
  result = { state: 'sent', number: 'R-1042', githubUrl: 'https://example.test/new' },
  changed = false,
  delay = 0,
  install = false,
}: {
  on?: boolean;
  result?: ReportResult;
  changed?: boolean;
  delay?: number;
  install?: boolean;
} = {}) {
  const calls: { path: string; body?: Record<string, unknown> }[] = [];
  let drafts = 0;
  /** Drafts on disk: made, minus the ones replaced or discarded; and the most drafts at once. */
  const live = new Map<string, ReportDraft>();
  let inFlight = 0;
  let most = 0;
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    if (path === '/api/report/discard') live.delete(body.id);
    if (path === '/api/report/send') live.delete(body.id);
    if (path === '/api/report') return Response.json({ on, discussions: 'https://example.test/d' });
    if (path === '/api/report/discard') return Response.json({});
    if (path === '/api/report/send') return Response.json(result);
    drafts++;
    const id = `d${drafts}`;
    inFlight++;
    most = Math.max(most, inFlight);
    await new Promise((done) => setTimeout(done, delay));
    inFlight--;
    const details = [
      ...DETAILS.map((d) =>
        body?.removed?.includes(d.key)
          ? { ...d, value: '', removed: true }
          : changed && drafts === 2 && d.key === 'log'
            ? { ...d, value: 'NEW' }
            : d,
      ),
      ...(body?.lastTurn
        ? [{ key: 'turn' as const, value: 'asked: hi\n\nanswered: hello', removed: false }]
        : []),
    ];
    const draft: ReportDraft = {
      id: `d${drafts}`,
      at: '2026-12-12T10:00:00.000Z',
      kind: body?.kind,
      what: body?.what,
      details,
      file: `.ape/reports/d${drafts}.json`,
      ...(install && {
        install: { id: '00000000-0000-4000-8000-000000000000', since: '2026-12-12T10:00:00.000Z' },
      }),
    };
    live.set(id, draft);
    if (body?.replaces) live.delete(body.replaces);
    return Response.json(draft, { status: 201 });
  });
  return {
    fetch: fetch as unknown as typeof globalThis.fetch,
    calls,
    live,
    most: () => most,
    pending: () => inFlight,
  };
}

const show = (fetch: typeof globalThis.fetch, extra?: React.ReactNode) =>
  render(
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
      <HeartLink value={{ token: 't', fetch }}>
        <ReportFlag />
        {extra}
      </HeartLink>
    </I18nProvider>,
  );

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getDisplayMedia: vi.fn(async () => Promise.reject(new Error('no'))) },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('cuts a noted error to what a draft takes', () => {
  noteError({ code: 'x'.repeat(200), message: 'm'.repeat(5000), stack: 's'.repeat(20_000) });
  const last = studioErrors().at(-1);
  expect([last?.code.length, last?.message.length, last?.stack?.length]).toEqual([80, 2000, 8000]);
});

describe('the sheet keeps one draft at most', () => {
  const open = async (fake: ReturnType<typeof server>) => {
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    await screen.findByText('Details (3)', undefined, { timeout: 3000 });
    fireEvent.click(screen.getByText('Details (3)'));
  };
  const settled = (fake: ReturnType<typeof server>, size: number) =>
    waitFor(() => {
      expect(fake.pending()).toBe(0);
      expect(fake.live.size).toBe(size);
    });

  it('tick then untick the last turn: one draft left, without the turn', async () => {
    const fake = server({ delay: 20 });
    await open(fake);
    const turn = screen.getByRole('switch', { name: 'Include the last agent turn' });
    fireEvent.click(turn);
    fireEvent.click(turn);
    await waitFor(() =>
      expect(fake.calls.filter((c) => c.path === '/api/report/draft')).toHaveLength(3),
    );
    await settled(fake, 1);
    expect([...fake.live.values()][0]?.details.some((d) => d.key === 'turn')).toBe(false);
    expect(fake.most()).toBe(1);
  });

  it('remove two lines quickly: one draft left, holding neither', async () => {
    const fake = server({ delay: 20 });
    await open(fake);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Server log' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Agent' }));
    await waitFor(() =>
      expect(fake.calls.filter((c) => c.path === '/api/report/draft')).toHaveLength(3),
    );
    await settled(fake, 1);
    const [left] = fake.live.values();
    expect(
      left?.details
        .filter((d) => d.removed)
        .map((d) => d.key)
        .sort(),
    ).toEqual(['agent', 'log']);
    expect(fake.most()).toBe(1);
  });

  it('close while a draft is on its way: nothing is left', async () => {
    const fake = server({ delay: 30 });
    await open(fake);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Server log' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await settled(fake, 0);
  });

  it('a double click on the flag leaves only the second sheet', async () => {
    const fake = server({ delay: 30 });
    show(fake.fetch);
    const flag = await screen.findByRole('button', { name: 'Report a problem' });
    fireEvent.click(flag);
    fireEvent.click(flag);
    await settled(fake, 1);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(fake.live.size).toBe(0));
  });
});

describe('the report flag and sheet', () => {
  it.each([true, false])(
    'says the install ID is included only when it is (%s)',
    async (install) => {
      const fake = server({ install });
      show(fake.fetch);
      fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
      await screen.findByText('Details (3)');
      expect(!!screen.queryByText('Your install ID is included.')).toBe(install);
    },
  );

  it("deletes the sheet's draft when it closes without Send", async () => {
    const fake = server();
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    await screen.findByText('Details (3)');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(fake.calls.find((c) => c.path === '/api/report/discard')?.body).toEqual({ id: 'd1' }),
    );
    expect(fake.calls.some((c) => c.path === '/api/report/send')).toBe(false);
  });

  it('draws nothing while reports are off', async () => {
    const fake = server({ on: false });
    show(fake.fetch);
    await waitFor(() => expect(fake.calls).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Report a problem' })).toBeNull();
  });

  it('sends only on Send, without the removed line, then shows the number', async () => {
    const fake = server();
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    await screen.findByText('Details (3)');
    expect(fake.calls.some((c) => c.path === '/api/report/send')).toBe(false);
    // The capture was refused: paste is the fallback.
    expect(screen.getByText('Paste a picture here, or attach one.')).toBeTruthy();
    fireEvent.click(screen.getByText('Details (3)'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Server log' }));
    expect(screen.getByText('Details (2)')).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    type('What happened?', 'It broke');
    type('What did you expect?', 'It works');
    // Nothing stores the letter's address: the field starts empty.
    expect((screen.getByLabelText('Email for a reply (optional)') as HTMLInputElement).value).toBe(
      '',
    );
    // The removal was redrafted at once: the saved draft never holds the line.
    await waitFor(() =>
      expect(fake.calls.filter((c) => c.path === '/api/report/draft').at(-1)?.body).toMatchObject({
        removed: ['log'],
        replaces: 'd1',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Your report is R-1042.');
    const sent = fake.calls.find((c) => c.path === '/api/report/send');
    expect(sent?.body).toEqual({ id: 'd3', removed: ['log'] });
    expect(screen.getByRole('button', { name: 'Also post on GitHub' })).toBeTruthy();
  });

  it('shows the last turn in full only when ticked', async () => {
    const fake = server();
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    await screen.findByText('Details (3)');
    expect(screen.queryByText('hello')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Include the last agent turn' }));
    await screen.findByText('hello');
    expect(screen.getByText('claude answered')).toBeTruthy();
    expect(fake.calls.at(-1)?.body?.lastTurn).toBe(true);
  });

  it('shows changed details again instead of sending them', async () => {
    const fake = server({ changed: true });
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    await screen.findByText('Details (3)');
    type('What happened?', 'a');
    type('What did you expect?', 'b');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(/Some details changed/);
    expect(fake.calls.some((c) => c.path === '/api/report/send')).toBe(false);
  });

  it('says honestly that a report that could not go waits on this computer', async () => {
    const fake = server({
      result: { state: 'waiting', file: '.ape/reports/d2.json', why: 'failed' },
    });
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    await screen.findByText('Details (3)');
    type('What happened?', 'a');
    type('What did you expect?', 'b');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Report saved');
    expect(screen.getByText(/home is busy/)).toBeTruthy();
  });

  it.each([
    [{ state: 'waiting', file: '.ape/reports/d2.json', why: 'refused' }, /refused this report/],
    [{ state: 'sent', number: '', githubUrl: null }, /Your report was sent/],
    [{ state: 'waiting', file: '.ape/reports/d2.json', why: 'offline' }, /offline/i],
  ] as const)(
    'tells a refusal and a sent report with no number apart (%#)',
    async (result, words) => {
      const fake = server({ result: result as ReportResult });
      show(fake.fetch);
      fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
      await screen.findByText('Details (3)');
      type('What happened?', 'a');
      type('What did you expect?', 'b');
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      await screen.findByText(words);
    },
  );

  it('points an idea to the discussions and offers no Send', async () => {
    const fake = server();
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    await screen.findByText('Details (3)');
    fireEvent.click(screen.getByLabelText('An idea'));
    expect(screen.getByRole('link', { name: 'Open the discussions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  });

  it('"Report this" opens the report with its error, and keeps the error for the details', async () => {
    const fake = server();
    show(fake.fetch, <ReportThis area="preview" code="failed" message="boom" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Report this' }));
    await screen.findByText('Details (3)');
    const draft = fake.calls.find((c) => c.path === '/api/report/draft');
    expect(draft?.body?.from).toEqual({ area: 'preview', code: 'failed' });
    expect(studioErrors().at(-1)).toEqual({ code: 'preview.failed', message: 'boom' });
  });
});

describe('the picture', () => {
  it('turns a drag into a box in fractions, clamped to the picture', () => {
    const rect = { left: 10, top: 20, width: 100, height: 50 };
    expect(boxFrom(rect, { x: 60, y: 45 }, { x: 10, y: 20 })).toEqual({
      x: 0,
      y: 0,
      w: 0.5,
      h: 0.5,
    });
    expect(boxFrom(rect, { x: 0, y: 0 }, { x: 500, y: 500 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('takes only a PNG of 2 MB at most', async () => {
    expect(await pictureFile(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).toBeUndefined();
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' });
    expect(await pictureFile(big)).toBeUndefined();
    const ok = await act(() => pictureFile(new File(['x'], 'a.png', { type: 'image/png' })));
    expect(ok).toMatch(/^data:image\/png;base64,/);
  });

  it('splits the turn into what was asked and answered', () => {
    expect(splitTurn('asked: a\n\nanswered: b')).toEqual({ asked: 'a', answered: 'b' });
  });
});
