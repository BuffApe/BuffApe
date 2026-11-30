// Kill switches against a fake API: switching off and on after asking, the operator's name, and
// the console's banner over every screen while a switch is off (for the Owner only).
import type { SwitchRow } from '@buffcore/contracts/ops';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { fakeFetch, type Handlers, owner, product } from '../../test/helpers.tsx';

const OLIVIA = owner.user.id;
const empty = () => ({ body: { items: [], nextCursor: null } });

function start(handlers: Handlers, path: string) {
  window.history.replaceState(null, '', path);
  const api = fakeFetch(handlers);
  const Admin = createAdmin({ apiUrl: 'http://api.test', product, fetch: api.fetch });
  render(<Admin />);
  return api;
}

/** A fake ops module: two switches that the routes flip, recording who flipped them. */
function switchboard() {
  const rows: SwitchRow[] = [
    {
      key: 'notes.title',
      kind: 'purpose',
      description: 'A title for a new note',
      off: false,
      changedAt: null,
      changedBy: null,
    },
    {
      key: 'exports',
      kind: 'module',
      description: 'Typed answers only.',
      off: false,
      changedAt: null,
      changedBy: null,
    },
  ];
  const flip = (key: string, off: boolean) => {
    const row = rows.find((r) => r.key === key) as SwitchRow;
    Object.assign(row, { off, changedAt: '2026-10-12T14:05:00.000Z', changedBy: OLIVIA });
    return { body: row };
  };
  return {
    rows,
    handlers: {
      'GET /v1/me': () => ({ body: owner }),
      'GET /v1/admin/ops/switches': () => ({ body: { items: rows } }),
      'POST /v1/admin/ops/switches/notes.title/off': () => flip('notes.title', true),
      'POST /v1/admin/ops/switches/notes.title/on': () => flip('notes.title', false),
      'GET /v1/admin/operators': () => ({
        body: { items: [{ userId: OLIVIA, name: 'Olivia Owner', email: 'o@example.test' }] },
      }),
      'GET /v1/admin/errors': empty,
    } satisfies Handlers,
  };
}

const banner = () => screen.queryByText('A kill switch is off');

describe('Kill switches', () => {
  it('switches a purpose off and back on after asking, and the banner follows', async () => {
    const board = switchboard();
    const api = start(board.handlers, '/operations/switches');
    const list = await screen.findByRole('table', { name: 'Kill switches' });
    expect(within(list).getAllByText('Never changed')).toHaveLength(2);
    expect(banner()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Switch off notes.title' }));
    const ask = await screen.findByRole('dialog', { name: 'Switch off notes.title?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Switch off' }));
    expect(await screen.findByText('notes.title is off.')).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'POST /v1/admin/ops/switches/notes.title/off')).toBe(
      true,
    );
    // The list and the banner read again; the banner has no way to the screen it is on.
    expect(await screen.findByRole('button', { name: 'Switch on notes.title' })).toBeTruthy();
    expect(await screen.findByText('A kill switch is off')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open kill switches' })).toBeNull();
    expect(within(list).getByText('Olivia Owner')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Switch on notes.title' }));
    const again = await screen.findByRole('dialog', { name: 'Switch notes.title back on?' });
    fireEvent.click(within(again).getByRole('button', { name: 'Switch on' }));
    expect(await screen.findByText('notes.title is on again.')).toBeTruthy();
    await waitFor(() => expect(banner()).toBeNull());
    expect(board.rows[0]?.off).toBe(false);
  });

  it('shows the banner over another screen while a switch is off, with a way to the switches', async () => {
    const board = switchboard();
    (board.rows[1] as SwitchRow).off = true;
    start(board.handlers, '/operations/errors');
    expect(await screen.findByText('A kill switch is off')).toBeTruthy();
    expect(
      screen.getByText(
        'exports is stopped, and its fallback answers until it is switched back on.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open kill switches' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Kill switches' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open kill switches' })).toBeNull();
  });

  it('shows no banner while every switch is on', async () => {
    const board = switchboard();
    const api = start(board.handlers, '/operations/errors');
    await screen.findByRole('heading', { level: 1, name: 'Errors' });
    await waitFor(() =>
      expect(api.calls.some((c) => c.key === 'GET /v1/admin/ops/switches')).toBe(true),
    );
    expect(banner()).toBeNull();
  });

  it('never reads the switches for an operator who is not the Owner', async () => {
    const board = switchboard();
    (board.rows[0] as SwitchRow).off = true;
    const support = { ...owner, operator: { roles: ['support'], needsTwoFactor: false } };
    const api = start(
      {
        ...board.handlers,
        'GET /v1/me': () => ({ body: support }),
        'GET /v1/admin/accounts': empty,
      },
      '/people/accounts',
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'GET /v1/admin/ops/switches')).toBe(false);
    expect(banner()).toBeNull();
  });
});
