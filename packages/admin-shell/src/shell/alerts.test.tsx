// Operator alerts (BR4): the menu's two switches, and the operator menu reading and saving them.
// What an alert says is the emails' (`@buffcore/emails`' alerts tests). English and en-XA.
import { createClient } from '@buffcore/sdk';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AdminContext,
  type AdminContextValue,
  type Prefs,
  PrefsContext,
} from '../admin-context.ts';
import { fakeFetch, owner, plainEnglish, product, renderIn } from '../test/helpers.tsx';
import { AlertsRow } from './AlertsRow.tsx';
import { OperatorMenu } from './OperatorMenu.tsx';
import { OperatorMenuView } from './OperatorMenuView.tsx';

const row = (urgent: boolean, digest: boolean, failed = false) => {
  const onUrgent = vi.fn();
  const onDigest = vi.fn();
  renderIn(<AlertsRow {...{ urgent, digest, onUrgent, onDigest, failed }} />);
  return { onUrgent, onDigest };
};

describe('The operator menu’s alerts', () => {
  it('shows each switch as it is, and says what each sends', () => {
    row(true, false);
    expect(screen.getByRole('switch', { name: 'Urgent alerts' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('switch', { name: 'Daily digest' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(screen.getByText(/by email and push, when something goes down/)).toBeTruthy();
    expect(screen.queryByText(/No alerts come to you/)).toBeNull();
  });

  it('changes one switch at a time', () => {
    const { onUrgent, onDigest } = row(true, false);
    fireEvent.click(screen.getByRole('switch', { name: 'Daily digest' }));
    expect(onDigest).toHaveBeenCalledWith(true);
    expect(onUrgent).not.toHaveBeenCalled();
  });

  it('says nothing comes when both are off, and when a change didn’t save', () => {
    row(false, false, true);
    expect(screen.getByText('No alerts come to you. Status still shows everything.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('That change didn’t save. Try again.');
  });

  it('sits in the open menu, above sign out', () => {
    renderIn(
      <OperatorMenuView
        name="Sam Okafor"
        email="sam@example.test"
        roles={['Owner']}
        open
        onToggle={() => {}}
        mode="system"
        onMode={() => {}}
        onSignOut={() => {}}
      >
        <AlertsRow urgent digest onUrgent={() => {}} onDigest={() => {}} />
      </OperatorMenuView>,
    );
    const menu = screen.getByRole('region', { name: 'Your account' });
    expect(menu.textContent).toMatch(/Alerts.*Sign out/);
  });

  it('takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(
      <AlertsRow urgent={false} digest={false} failed onUrgent={() => {}} onDigest={() => {}} />,
      'en-XA',
    );
    expect(plainEnglish(container)).toEqual([]);
  });
});

const ALERTS = 'GET /v1/admin/notifications/alerts';
const SAVE = 'PATCH /v1/admin/notifications/alerts';

/** The real menu, opened, on an operator; `saves` says whether a change saves. */
function menu(me: typeof owner, saves = true) {
  const state = { urgent: true, digest: false };
  const api = fakeFetch({
    [ALERTS]: () => ({ body: state }),
    [SAVE]: (body) => {
      if (!saves)
        return { status: 500, body: { code: 'internal', messageKey: 'core.errors.internal' } };
      Object.assign(state, body);
      return { body: state };
    },
  });
  const admin = {
    api: createClient({ baseUrl: 'http://api.test', fetch: api.fetch }),
    product,
    me,
    signOut: async () => undefined,
  } as unknown as AdminContextValue;
  const prefs = { mode: 'system', setMode: () => undefined } as unknown as Prefs;
  renderIn(
    <AdminContext.Provider value={admin}>
      <PrefsContext.Provider value={prefs}>
        <OperatorMenu />
      </PrefsContext.Provider>
    </AdminContext.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: new RegExp(me.user.name) }));
  return { ...api, state };
}

const urgent = () => screen.findByRole('switch', { name: 'Urgent alerts' });
const digest = () => screen.getByRole('switch', { name: 'Daily digest' });

describe('The operator menu reads and saves the alerts', () => {
  it('shows the saved switches, and saves each on its tap', async () => {
    const { calls, state } = menu(owner);
    expect((await urgent()).getAttribute('aria-checked')).toBe('true');
    expect(digest().getAttribute('aria-checked')).toBe('false');
    await act(async () => fireEvent.click(digest()));
    expect(calls.filter((c) => c.key === SAVE).map((c) => c.body)).toEqual([{ digest: true }]);
    expect(state).toEqual({ urgent: true, digest: true });
    expect(digest().getAttribute('aria-checked')).toBe('true');
  });

  it('puts a switch back, and says so, when the save fails', async () => {
    menu(owner, false);
    fireEvent.click(await urgent());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect((await urgent()).getAttribute('aria-checked')).toBe('true');
  });

  it('shows no alerts to an operator who can’t see Status, nor asks for them', async () => {
    const support = { ...owner, operator: { roles: ['support'], needsTwoFactor: false } };
    const { calls } = menu(support);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Your account' })).toBeTruthy());
    expect(screen.queryByRole('switch', { name: 'Urgent alerts' })).toBeNull();
    expect(calls.map((c) => c.key)).not.toContain(ALERTS);
  });
});
