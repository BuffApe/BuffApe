// Status and the apps switch wired to their routes (v0.6 S20), answers checked against the routes'
// schemas: the server's states as it decided them (Unknown never green), names in words, one row
// per channel naming its services, and the apps switched off with a "back by" sent with it.
import { getStatus, listSwitches, type OpsStatus, type SwitchRow } from '@buffcore/contracts/ops';
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { fakeFetch, type Handlers, owner, product } from '../../test/helpers.tsx';
import { operators } from '../../test/inbox.tsx';
import { answer, key } from '../../test/queue.tsx';

const AT = '2026-10-13T14:30:00.000Z';
const GONE = '01928c6e-0000-7000-8000-0000000000ff';

const status: OpsStatus = {
  checkedAt: AT,
  windowMinutes: 15,
  processes: [
    { name: 'api', state: 'healthy', lastSeenAt: AT, release: 'r1' },
    { name: 'worker', state: 'unknown', lastSeenAt: null, release: null },
    { name: 'speech', state: 'healthy', lastSeenAt: AT, release: 'r1' },
  ],
  stores: [
    { key: 'database', state: 'healthy' },
    { key: 'redis', state: 'healthy' },
  ],
  ai: [{ provider: 'anthropic', state: 'healthy', calls: 4, failed: 0, lastCallAt: AT }],
  channels: [
    {
      channel: 'email',
      state: 'healthy',
      services: ['resend'],
      messages: 3,
      failed: 0,
      lastTest: null,
    },
    {
      channel: 'push',
      state: 'unknown',
      services: ['fcm', 'web'],
      messages: 0,
      failed: 0,
      lastTest: null,
    },
  ],
  backups: [
    { kind: 'backup', state: 'healthy', lastRunAt: AT, lastOkAt: AT, reason: null },
    { kind: 'restore_test', state: 'down', lastRunAt: AT, lastOkAt: null, reason: 'wrong_key' },
  ],
  modules: [
    {
      key: 'payments',
      name: 'Payments',
      lines: [
        {
          key: 'payments.events',
          name: 'Stripe events',
          state: 'healthy',
          value: 'Test mode',
          lastSeenAt: '2026-10-13T14:29:56.000Z',
          screen: '/ext/payments',
        },
      ],
    },
  ],
};

/** Every URL the console asked for, with its query. */
const urls: string[] = [];

function start(handlers: Handlers, path: string) {
  urls.length = 0;
  window.history.replaceState(null, '', path);
  const api = fakeFetch({ 'GET /v1/me': () => ({ body: owner }), ...handlers });
  const fetch = ((url: string, init?: RequestInit) => {
    urls.push(String(url));
    return api.fetch(url, init);
  }) as typeof globalThis.fetch;
  const Admin = createAdmin({ apiUrl: 'http://api.test', product, fetch });
  render(<Admin />);
  return api;
}

const row = (name: string) => screen.getAllByText(name)[0]?.closest('[role=row]') as HTMLElement;

describe('Operations › Status', () => {
  it('shows what the server answered: Unknown stays Unknown and is never green', async () => {
    start({ [key(getStatus)]: () => answer(getStatus, status) }, '/operations/status');
    await screen.findByText('Worker');
    const worker = row('Worker');
    const unknown = within(worker).getByText('Unknown');
    expect(unknown.style.border).toContain('dashed');
    expect(unknown.style.background).not.toContain('success');
    expect(within(worker).getByText('Never heard from since the stack started')).toBeTruthy();
    // Nothing is called healthy while anything is Unknown.
    expect(screen.queryByText('Everything checked is healthy.')).toBeNull();
    // The product's own process by its name; providers and services by theirs, a row per channel.
    expect(within(row('speech')).getByText('Healthy')).toBeTruthy();
    expect(within(row('Anthropic')).getByText('0 of 4 calls failed')).toBeTruthy();
    expect(within(row('Resend')).getByText('Email')).toBeTruthy();
    const push = row('Firebase Cloud Messaging (Android) and Web push (browsers)');
    expect(within(push).getByText('Unknown')).toBeTruthy();
    // No instance count, no check time: only what the server answers.
    expect(screen.queryByText(/running/)).toBeNull();
    expect(screen.queryByText(/ ms$/)).toBeNull();
    // The failed test in words, never the tool's message.
    expect(screen.getByText('The backup key doesn’t open this backup.')).toBeTruthy();
    expect(screen.getByText('1 part is down')).toBeTruthy();
  });

  it('shows a module’s lines as the server named them, with their age, each opening its screen', async () => {
    start({ [key(getStatus)]: () => answer(getStatus, status) }, '/operations/status');
    const line = await screen.findByRole('button', { name: 'Stripe events' });
    expect(screen.getByRole('table', { name: 'Payments' })).toBeTruthy();
    expect(within(row('Stripe events')).getByText('Test mode')).toBeTruthy();
    expect(within(row('Stripe events')).getByText('Last heard 4 seconds ago')).toBeTruthy();
    fireEvent.click(line);
    await waitFor(() => expect(window.location.pathname).toBe('/ext/payments'));
  });

  it('checks again when asked', async () => {
    const api = start({ [key(getStatus)]: () => answer(getStatus, status) }, '/operations/status');
    await screen.findByText('Worker');
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(api.calls.filter((c) => c.key === key(getStatus)).length).toBe(2));
  });

  it('says so when the status can’t be read', async () => {
    start(
      {
        [key(getStatus)]: () => ({
          status: 500,
          body: { code: 'internal', messageKey: 'core.errors.internal' },
        }),
      },
      '/operations/status',
    );
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('Processes')).toBeNull();
  });
});

describe('Kill switches › apps', () => {
  const apps = (more: Partial<SwitchRow> = {}): SwitchRow => ({
    key: 'apps',
    kind: 'module',
    description: 'The apps show the maintenance notice.',
    off: false,
    changedAt: AT,
    changedBy: GONE,
    ...more,
  });

  it('asks with a "back by", sends it, and the row shows it; a former operator is never an ID', async () => {
    const rows = [apps()];
    const BACK = '2026-10-13T16:30:00.000Z';
    start(
      {
        ...operators,
        [key(listSwitches)]: () => answer(listSwitches, { items: rows }),
        'POST /v1/admin/ops/switches/apps/off': () => {
          rows[0] = apps({ off: true, changedBy: owner.user.id, backBy: BACK });
          return { body: rows[0] };
        },
      },
      '/operations/switches',
    );
    const list = await screen.findByRole('table', { name: 'Kill switches' });
    expect(within(list).getByText('No longer an operator')).toBeTruthy();
    expect(within(list).queryByText(GONE)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Switch off apps' }));
    const ask = await screen.findByRole('dialog', { name: 'Switch off the apps?' });
    fireEvent.change(within(ask).getByRole('combobox'), { target: { value: '120' } });
    fireEvent.click(within(ask).getByRole('button', { name: 'Switch off the apps' }));
    expect(await screen.findByText('apps is off.')).toBeTruthy();
    const sent = new URL(urls.find((u) => u.includes('/switches/apps/off')) ?? '');
    const backBy = Date.parse(sent.searchParams.get('backBy') ?? '');
    // Two hours from when the Owner said yes.
    expect(Math.abs(backBy - (Date.now() + 120 * 60_000))).toBeLessThan(60_000);
    expect(
      await screen.findByText(`The notice says back by ${formatDateTime('en', BACK)}.`),
    ).toBeTruthy();
    expect(within(list).getByText('Olivia Owner')).toBeTruthy();
  });

  it('sends no time when none is picked', async () => {
    start(
      {
        ...operators,
        [key(listSwitches)]: () => answer(listSwitches, { items: [apps()] }),
        'POST /v1/admin/ops/switches/apps/off': () => ({ body: apps({ off: true }) }),
      },
      '/operations/switches',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off apps' }));
    const ask = await screen.findByRole('dialog', { name: 'Switch off the apps?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Switch off the apps' }));
    expect(await screen.findByText('apps is off.')).toBeTruthy();
    const sent = new URL(urls.find((u) => u.includes('/switches/apps/off')) ?? '');
    expect(sent.searchParams.has('backBy')).toBe(false);
  });
});
