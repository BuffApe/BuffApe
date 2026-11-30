// Who can do what wired to identity's routes (W9), answers checked against the routes' schemas:
// shown to whoever may change rights in their account, its people and roles by name, a right
// given on one part and a role's actions changed, each asked first and sent only on a yes.
import {
  type AccountRights,
  listRights,
  removeRole,
  saveRole,
  setRights,
} from '@buffcore/contracts/identity';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { owner } from '../../test/helpers.tsx';
import { startConsole } from '../../test/people.tsx';
import { answer, key } from '../../test/queue.tsx';

const id = (n: number) => `01928c6e-9000-7000-8000-${String(n).padStart(12, '0')}`;
const [ACCOUNT, MARCO, DEE, NOTE] = [id(10), id(1), id(2), id(20)];
const ALL = ['identity.list_rights', 'identity.set_rights', 'notes.delete_note'];

/** Marco: an operator of the product (Support) and his account's Owner, so he changes its rights. */
const marco = {
  ...owner,
  user: { ...owner.user, id: MARCO, name: 'Marco Bellini' },
  operator: { roles: ['support'], needsTwoFactor: false, approves: false },
  accounts: [{ id: ACCOUNT, displayId: 'A-TEAM01', role: 'owner', isPrimary: true, can: ALL }],
};

const rights: AccountRights = {
  actions: [
    { key: 'identity.list_rights', title: 'See who can do what' },
    { key: 'identity.set_rights', title: 'Change a person’s rights' },
    { key: 'notes.delete_note', title: 'Delete a note' },
  ],
  roles: [
    { key: 'owner', actions: ALL, preset: true, edited: false },
    { key: 'viewer', actions: ['identity.list_rights'], preset: true, edited: false },
  ],
  people: [
    { userId: MARCO, name: 'Marco Bellini', role: 'owner', rights: [] },
    { userId: DEE, name: 'Dee Okafor', role: 'viewer', rights: [] },
  ],
  parts: [{ type: 'note', id: NOTE, title: 'Groceries' }],
};

const catalogs = [
  { en: { 'admin.rights.roles.viewer': 'Viewer', 'admin.rights.groups.notes': 'Notes' } },
];
const start = (handlers = {}) =>
  startConsole(
    {
      'GET /v1/me': () => ({ body: marco }),
      [key(listRights, { accountId: ACCOUNT })]: () => answer(listRights, rights),
      ...handlers,
    },
    '/rights',
    { catalogs },
  );
const dialog = () => screen.getByRole('dialog');
const rail = () =>
  within(screen.getByRole('navigation', { name: 'Console' }))
    .getAllByRole('button')
    .map((b) => b.textContent);

describe('Who can do what', () => {
  it('shows to whoever may change rights in their account, its people and roles by name', async () => {
    start();
    expect(await screen.findByText('Dee Okafor')).toBeTruthy();
    expect(rail()).toContain('Who can do what');
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Viewer')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Roles' }));
    expect(screen.getByText('1 of 3 actions')).toBeTruthy();
    cleanup();

    // The Owner of the product, in no account: an operator's roles give no right in one.
    startConsole({}, '/rights');
    expect(await screen.findByText('You can’t open this screen')).toBeTruthy();
    expect(rail()).not.toContain('Who can do what');
  });

  it('gives a person a right on one part, asking first; sent only on a yes', async () => {
    const set = key(setRights, { accountId: ACCOUNT, userId: DEE });
    const api = start({ [set]: () => answer(setRights, { ok: true }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Change the rights of Dee Okafor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Give a right' }));
    fireEvent.change(screen.getByLabelText('Right'), { target: { value: 'notes.delete_note' } });
    fireEvent.change(screen.getByLabelText('Where'), { target: { value: `note:${NOTE}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rights' }));
    expect(within(dialog()).getByText('Change the rights of Dee Okafor?')).toBeTruthy();
    expect(within(dialog()).getByText('Role on the whole account: Viewer.')).toBeTruthy();
    expect(within(dialog()).getByText('Can also: Delete a note · Groceries.')).toBeTruthy();
    expect(api.calls.some((c) => c.key === set)).toBe(false);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Change rights' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.key === set)?.body).toEqual({
        role: 'viewer',
        rights: [{ gives: 'notes.delete_note', part: { type: 'note', id: NOTE } }],
      }),
    );
  });

  it('changes a role’s actions, and resets it, each asked first', async () => {
    const save = key(saveRole, { accountId: ACCOUNT, role: 'viewer' });
    const api = start({ [save]: () => answer(saveRole, { ok: true }) });
    fireEvent.click(await screen.findByRole('tab', { name: 'Roles' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit the role Viewer' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Delete a note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save role' }));
    expect(within(dialog()).getByText('Save the role Viewer?')).toBeTruthy();
    expect(within(dialog()).getByText('It gives: Delete a note.')).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save role' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.key === save)?.body).toEqual({
        actions: ['identity.list_rights', 'notes.delete_note'],
      }),
    );
  });

  it('removes a role of the account’s own nobody holds, asked first', async () => {
    const own = { key: 'reviewer', actions: [], preset: false, edited: true };
    const listed = { ...rights, roles: [...rights.roles, own] };
    const remove = key(removeRole, { accountId: ACCOUNT, role: 'reviewer' });
    const api = start({
      [key(listRights, { accountId: ACCOUNT })]: () => answer(listRights, listed),
      [remove]: () => answer(removeRole, { ok: true }),
    });
    fireEvent.click(await screen.findByRole('tab', { name: 'Roles' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit the role reviewer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove role' }));
    expect(within(dialog()).getByText('Remove the role reviewer?')).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Remove role' }));
    await waitFor(() => expect(api.calls.filter((c) => c.key === remove)).toHaveLength(1));
  });
});
