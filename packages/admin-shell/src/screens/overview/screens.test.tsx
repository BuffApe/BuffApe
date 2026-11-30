// The Overview wired to its routes (v0.6 S19): first for the Owner, high flags pinned while the
// inbox lists them open, what waits in each view, status in a few honest lines, AI spend with `ai`,
// and the product's panels. Route answers are checked against the routes' schemas.
import { getAiUsage } from '@buffcore/contracts/ai';
import { getWeeklySummary, type WeeklySummary } from '@buffcore/contracts/automation';
import { type InboxItem, listInbox } from '@buffcore/contracts/inbox';
import { getStatus, type OpsStatus } from '@buffcore/contracts/ops';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { query, startConsole, urls } from '../../test/people.tsx';
import { AT, answer, highFlag, key, lowFlag, reportItem } from '../../test/queue.tsx';

const row = ({ detail: _d, note: _n, ...rest }: InboxItem) => rest;
const secondHigh = { ...highFlag, id: `${highFlag.id.slice(0, -3)}504`, displayId: 'IN-FLG004' };

const healthy: OpsStatus = {
  checkedAt: AT,
  windowMinutes: 15,
  processes: [
    { name: 'api', state: 'healthy', lastSeenAt: AT, release: null },
    { name: 'worker', state: 'unknown', lastSeenAt: null, release: null },
  ],
  stores: [
    { key: 'database', state: 'healthy' },
    { key: 'redis', state: 'healthy' },
  ],
  ai: [
    { provider: 'anthropic', state: 'healthy', calls: 4, failed: 0, lastCallAt: AT },
    { provider: 'openai', state: 'degraded', calls: 5, failed: 1, lastCallAt: AT },
  ],
  channels: [
    {
      channel: 'email',
      state: 'healthy',
      services: ['resend'],
      messages: 2,
      failed: 0,
      lastTest: null,
    },
    { channel: 'push', state: 'off', services: [], messages: 0, failed: 0, lastTest: null },
  ],
  backups: [
    { kind: 'backup', state: 'healthy', lastRunAt: AT, lastOkAt: AT, reason: null },
    { kind: 'restore_test', state: 'down', lastRunAt: AT, lastOkAt: null, reason: 'wrong_key' },
  ],
  modules: [],
};

const usage = (caps: { purpose: string; capMicroUsd: number; spentTodayMicroUsd: number }[]) => {
  const zero = { calls: 0, costMicroUsd: 0, tokensIn: 0, tokensOut: 0 };
  return answer(getAiUsage, {
    today: { ...zero, calls: 3, costMicroUsd: 410_000 },
    thisMonth: { ...zero, calls: 90, costMicroUsd: 9_640_000 },
    byDay: [],
    byPurpose: [],
    byClass: [],
    byProvider: [],
    byModel: [],
    caps,
  });
};

/** The inbox as a server holding these open items: each kind's page, `more` past one page. */
function inbox(open: () => InboxItem[], more: string[] = []) {
  return {
    [key(listInbox)]: () => {
      const kind = query('kind');
      const items = open().filter((i) => i.kind === kind && i.status === 'open');
      // Safety's order: high first, then as raised (the made-up flags were raised in list order).
      const high = (i: InboxItem) => (i.severity === 'high' ? 0 : 1);
      const ordered = kind === 'flag' ? items.sort((a, b) => high(a) - high(b)) : items;
      return answer(listInbox, {
        items: ordered.slice(0, Number(query('limit'))).map(row),
        nextCursor: more.includes(kind ?? '') ? (ordered.at(-1)?.id ?? null) : null,
      });
    },
    [key(getStatus)]: () => answer(getStatus, healthy),
    [key(getWeeklySummary)]: () => answer(getWeeklySummary, { week: null }),
  };
}

/** A week's summary as `automation` keeps it, with its page in the reader's language. */
const lastWeek: WeeklySummary = {
  from: '2026-06-01',
  to: '2026-06-07',
  numbers: {
    activeUsers: 42,
    sessions: null,
    reports: 3,
    flags: 1,
    highFlags: 0,
    waiting: 2,
    aiCostMicro: 1_500_000,
    newErrors: 0,
    backups: { ok: 7, failed: 0 },
    drafts: { approved: 2, edited: 1, rejected: 0 },
  },
  writtenAt: AT,
  paragraphs: ['A steady week: three reports, all answered.'],
};

const item = (over: Partial<InboxItem>): InboxItem => ({ ...reportItem, ...over });
const waiting = [
  highFlag,
  lowFlag,
  reportItem,
  item({ id: `${reportItem.id.slice(0, -3)}776`, kind: 'ai_draft', displayId: 'IN-DRF001' }),
  item({ id: `${reportItem.id.slice(0, -3)}777`, kind: 'alert', displayId: 'IN-ALR001' }),
];

/** The list of what waits, once the Overview has read everything. */
const needs = () => screen.findByRole('table', { name: 'Waiting for you' }, { timeout: 5000 });
const rail = () => screen.getByRole('navigation', { name: 'Console' });
const cell = (name: string) =>
  within(screen.getByRole('table', { name: 'Waiting for you' }))
    .getByText(name)
    .closest('[role="row"]') as HTMLElement;

describe('The Overview', { timeout: 15_000 }, () => {
  it('opens first for the Owner, and says what waits in each view', async () => {
    startConsole(
      inbox(() => waiting),
      '/',
      { features: ['automation'] },
    );
    await needs();
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(within(rail()).getAllByRole('button')[0]?.textContent).toContain('Overview');
    // A screen on its own: no section, so no crumbs.
    expect(screen.queryByRole('navigation', { name: 'Where you are' })).toBeNull();
    expect(within(cell('Safety')).getByText('1 high')).toBeTruthy();
    expect(within(cell('Safety')).getByText('2')).toBeTruthy();
    expect(within(cell('Support')).getByText('1')).toBeTruthy();
    expect(within(cell('AI drafts')).getByText('1')).toBeTruthy();
    expect(within(cell('Alerts')).getByText('1')).toBeTruthy();
    expect(within(cell('Reviews')).getByText('Nothing')).toBeTruthy();
    // Each view is read open, flags in Safety's order.
    const flags = urls.find((u) => u.includes('kind=flag')) ?? '';
    expect(Object.fromEntries(new URL(flags).searchParams)).toMatchObject({
      status: 'open',
      order: 'severity',
      limit: '100',
    });

    fireEvent.click(within(cell('Reviews')).getByText('Reviews'));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/reviews'));
    expect(window.location.search).toBe('?kind=set_review');
  });

  it('leaves out AI drafts without automation and AI spend without ai, reading neither', async () => {
    startConsole(
      inbox(() => waiting),
      '/',
    );
    await needs();
    expect(screen.queryByText('AI drafts')).toBeNull();
    expect(screen.queryByText('AI spend')).toBeNull();
    expect(urls.some((u) => u.includes('kind=ai_draft') || u.includes('/ai/usage'))).toBe(false);
  });

  it('keeps a high flag pinned until it is resolved, oldest first, and opens it', async () => {
    let open = [lowFlag, highFlag, secondHigh];
    startConsole(
      inbox(() => open),
      '/',
    );
    const pinned = await screen.findByRole('table', { name: 'High-severity flags' });
    expect(screen.getByText('2 high-severity flags wait for you')).toBeTruthy();
    const ids = within(pinned)
      .getAllByText(/IN-FLG/)
      .map((e) => e.textContent);
    expect(ids).toEqual(['IN-FLG001', 'IN-FLG004']);
    expect(within(pinned).queryByText('IN-FLG002')).toBeNull();

    // Still pinned when the Overview reads again, until the flag is decided.
    fireEvent.click(within(rail()).getByRole('button', { name: /Alerts/ }));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/alerts'));
    fireEvent.click(within(rail()).getByRole('button', { name: /Overview/ }));
    expect(await screen.findByText('2 high-severity flags wait for you')).toBeTruthy();

    open = [lowFlag, { ...secondHigh, status: 'resolved' }];
    fireEvent.click(within(rail()).getByRole('button', { name: /Alerts/ }));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/alerts'));
    fireEvent.click(within(rail()).getByRole('button', { name: /Overview/ }));
    await needs();
    await waitFor(() => expect(screen.queryByText(/high-severity flag/)).toBeNull());
    expect(within(cell('Safety')).getByText('1')).toBeTruthy();

    open = [highFlag];
    fireEvent.click(within(rail()).getByRole('button', { name: /Alerts/ }));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/alerts'));
    fireEvent.click(within(rail()).getByRole('button', { name: /Overview/ }));
    fireEvent.click(await screen.findByText('A note matched the test phrase'));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/safety'));
    expect(window.location.search).toBe(`?item=${highFlag.id}`);
  });

  it('reads 100+ where a view has more than one page', async () => {
    const reports = Array.from({ length: 100 }, (_, n) =>
      item({ id: `${reportItem.id.slice(0, -3)}${String(n).padStart(3, '0')}` }),
    );
    startConsole(
      inbox(() => [...waiting, ...reports], ['report']),
      '/',
    );
    await needs();
    expect(within(cell('Support')).getByText('100+')).toBeTruthy();
  });

  it('shows status in a few lines: a group as its worst part, Unknown never green, off left out', async () => {
    startConsole(
      inbox(() => []),
      '/',
    );
    const panel = (await screen.findByText('All status')).closest('section') as HTMLElement;
    const state = (name: string) =>
      within(panel).getByText(name).parentElement?.textContent?.replace(name, '');
    expect(state('API')).toBe('Healthy');
    expect(state('Worker')).toBe('Unknown');
    expect(state('Database')).toBe('Healthy');
    expect(state('AI providers')).toBe('Degraded');
    expect(state('Email')).toBe('Healthy');
    expect(state('Backups')).toBe('Down');
    expect(within(panel).queryByText('Push notifications')).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'All status' }));
    await waitFor(() => expect(window.location.pathname).toBe('/operations/status'));
  });

  it('shows AI spend today against the sum of the daily caps, with ai', async () => {
    startConsole(
      {
        ...inbox(() => []),
        [key(getAiUsage)]: () =>
          usage([
            { purpose: 'notes.title', capMicroUsd: 300_000, spentTodayMicroUsd: 0 },
            { purpose: 'notes.tidy', capMicroUsd: 200_000, spentTodayMicroUsd: 0 },
          ]),
      },
      '/',
      { features: ['ai'] },
    );
    expect(await screen.findByText('$0.41')).toBeTruthy();
    expect(screen.getByRole('meter').getAttribute('aria-valuemax')).toBe('500000');
    expect(screen.getByText('$9.64')).toBeTruthy();
    const asked = urls.find((u) => u.includes('/v1/admin/ai/usage')) ?? '';
    expect(new URL(asked).searchParams.get('days')).toBe('1');
  });

  it('shows the latest week’s numbers and page with automation, or the numbers alone', async () => {
    let week: WeeklySummary | null = lastWeek;
    startConsole(
      { ...inbox(() => []), [key(getWeeklySummary)]: () => answer(getWeeklySummary, { week }) },
      '/',
      { features: ['automation'] },
    );
    expect(await screen.findByText('A steady week: three reports, all answered.')).toBeTruthy();
    expect(screen.getByText('Active people')).toBeTruthy();
    expect(screen.getByText('$1.50')).toBeTruthy();
    expect(screen.queryByText('Sessions')).toBeNull();
    expect(urls.some((u) => u.includes('/v1/admin/automation/summary'))).toBe(true);

    // Without analytics, active people are left out; with no page, the numbers alone.
    week = { ...lastWeek, numbers: { ...lastWeek.numbers, activeUsers: null }, paragraphs: null };
    fireEvent.click(within(rail()).getByRole('button', { name: /Alerts/ }));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/alerts'));
    fireEvent.click(within(rail()).getByRole('button', { name: /Overview/ }));
    expect(await screen.findByText(/The numbers alone this week/)).toBeTruthy();
    expect(screen.queryByText('A steady week: three reports, all answered.')).toBeNull();
    expect(screen.queryByText('Active people')).toBeNull();
    expect(screen.getByText('Reports')).toBeTruthy();
  });

  it('says no week has ended without the weekly summary, and shows the product’s panels', async () => {
    const Learning = () => <p>Lessons this week</p>;
    startConsole(
      inbox(() => []),
      '/',
      {
        overview: [{ key: 'learning', title: 'admin.rail.overview', Panel: Learning }],
      },
    );
    expect(await screen.findByText(/No week has ended yet/)).toBeTruthy();
    expect(screen.getByText('Lessons this week')).toBeTruthy();
  });

  it('shows what failed to load, and tries again', async () => {
    let down = true;
    startConsole(
      {
        ...inbox(() => []),
        [key(getStatus)]: () =>
          down
            ? { status: 500, body: { code: 'internal', messageKey: 'core.errors.internal' } }
            : answer(getStatus, healthy),
      },
      '/',
    );
    // Two retries a second or two apart (the console's), then the error.
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 10_000 });
    down = false;
    fireEvent.click(retry);
    await needs();
  });
});
