// Who can do what (W9, a prototype): the people with their roles and single rights, the roles
// with what each gives, a person's rights and a role's actions being changed, and asking first.
// English, Spanish and en-XA.
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderIn } from '../../test/helpers.tsx';
import { PersonSheet } from './PersonSheet.tsx';
import { RightsView } from './RightsView.tsx';
import { RoleSheet } from './RoleSheet.tsx';
import { RightsScene } from './scenes.tsx';
import type { RightsData, RightsRole } from './types.ts';

const actions = [
  { key: 'projects.start_change', title: 'Start a change', group: 'Projects' },
  { key: 'projects.go_live', title: 'Go live', group: 'Projects' },
  { key: 'identity.list_rights', title: 'See who can do what', group: 'People' },
];
const owner: RightsRole = {
  key: 'owner',
  title: 'Owner',
  actions: actions.map((a) => a.key),
  preset: true,
  edited: false,
};
const builder: RightsRole = {
  key: 'builder',
  title: 'Builder',
  actions: ['projects.start_change'],
  preset: true,
  edited: false,
};
const reviewer: RightsRole = {
  key: 'reviewer',
  title: 'reviewer',
  actions: ['identity.list_rights'],
  preset: false,
  edited: true,
};
const goLive = { gives: 'projects.go_live', part: { type: 'project', id: 'p1' } };
const data: RightsData = {
  tab: 'people',
  actions,
  roles: [owner, builder, reviewer],
  parts: [{ type: 'project', id: 'p1', title: 'Riverbend app' }],
  selfId: 'marco',
  people: [
    { userId: 'marco', name: 'Marco Bellini', role: 'owner', rights: [] },
    { userId: 'dee', name: 'Dee Okafor', role: 'builder', rights: [goLive, { gives: 'reviewer' }] },
  ],
};
const dee = data.people[1] as RightsData['people'][number];
const page = { onTab: () => {}, onPerson: () => {}, onRole: () => {} };
/** Render it again, from scratch, with new props. */
const again = (ui: ReactElement) => {
  cleanup();
  return renderIn(ui);
};

describe('Who can do what', () => {
  it('lists each person with their role and what else they can do, and where', () => {
    renderIn(<RightsView {...data} {...page} />);
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Go live · Riverbend app')).toBeTruthy();
    expect(screen.getByText('Everything reviewer can do · The whole account')).toBeTruthy();
    expect(screen.getByText('Nothing besides their role')).toBeTruthy();
    expect(screen.queryByText('You hold every right')).toBeNull();
  });

  it('opens a person’s rights, and a tab', () => {
    const onPerson = vi.fn();
    const onTab = vi.fn();
    renderIn(<RightsView {...data} {...page} onPerson={onPerson} onTab={onTab} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change the rights of Dee Okafor' }));
    expect(onPerson).toHaveBeenCalledWith(dee);
    fireEvent.click(screen.getByRole('tab', { name: 'Roles' }));
    expect(onTab).toHaveBeenCalledWith('roles');
  });

  it('lists the roles, Owner fixed, and opens one or a new one', () => {
    const onRole = vi.fn();
    renderIn(<RightsView {...data} {...page} tab="roles" onRole={onRole} />);
    expect(screen.getByText('Every right')).toBeTruthy();
    expect(screen.getByText('Can’t be changed')).toBeTruthy();
    expect(screen.getAllByText('1 of 3 actions')).toHaveLength(2);
    expect(screen.getByText('This account’s own')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit the role Owner' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit the role Builder' }));
    expect(onRole).toHaveBeenCalledWith(builder);
    fireEvent.click(screen.getByRole('button', { name: 'New role' }));
    expect(onRole).toHaveBeenLastCalledWith(null);
  });

  it('names a person with single rights only as having no account role, in Spanish too', () => {
    const invited = { userId: 'ana', name: 'Ana Ruiz', role: '', rights: [goLive] };
    const withGuest = { ...data, people: [...data.people, invited] };
    renderIn(<RightsView {...withGuest} {...page} />);
    expect(screen.getByText('No account role')).toBeTruthy();
    expect(screen.getAllByText('Go live · Riverbend app')).toHaveLength(2);
    renderIn(<RightsView {...withGuest} {...page} />, 'es');
    expect(screen.getByText('Sin rol en la cuenta')).toBeTruthy();
    cleanup();
    renderIn(<RightsView {...data} {...page} />);
    expect(screen.queryByText('No account role')).toBeNull();
  });

  it('says a person alone holds every right, in Spanish too', () => {
    const alone = { ...data, people: [data.people[0] as RightsData['people'][number]] };
    renderIn(<RightsView {...alone} {...page} />);
    expect(screen.getByText('You hold every right')).toBeTruthy();
    renderIn(<RightsView {...alone} {...page} tab="roles" />, 'es');
    expect(screen.getByText('Tienes todos los permisos')).toBeTruthy();
    expect(screen.getByText('Todos los permisos')).toBeTruthy();
  });

  it('translates every word it shows (en-XA)', () => {
    renderIn(<RightsView {...data} {...page} />, 'en-XA');
    expect(screen.queryByText('Who can do what')).toBeNull();
    expect(screen.queryByText('Nothing besides their role')).toBeNull();
  });
});

describe('a person’s rights', () => {
  const sheet = {
    ...data,
    person: dee,
    draft: { role: dee.role, rights: dee.rights },
    adding: null,
    onRole: () => {},
    onRemove: () => {},
    onAdding: () => {},
    onSave: () => {},
    onClose: () => {},
  };

  it('picks a role, removes a right, and saves only a change', () => {
    const onRole = vi.fn();
    const onRemove = vi.fn();
    renderIn(<PersonSheet {...sheet} onRole={onRole} onRemove={onRemove} />);
    expect(screen.getByRole('button', { name: 'Save rights' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Owner/ }));
    expect(onRole).toHaveBeenCalledWith('owner');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Go live · Riverbend app' }));
    expect(onRemove).toHaveBeenCalledWith(0);
    again(<PersonSheet {...sheet} draft={{ role: 'owner', rights: [] }} />);
    expect(screen.getByText('Nothing besides their role')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save rights' }).hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('gives a right: what, then where, then adds it', () => {
    const onAdding = vi.fn();
    renderIn(<PersonSheet {...sheet} onAdding={onAdding} />);
    fireEvent.click(screen.getByRole('button', { name: 'Give a right' }));
    expect(onAdding).toHaveBeenCalledWith({ gives: '', where: '' });
    const adding = { gives: 'projects.go_live', where: '' };
    again(<PersonSheet {...sheet} adding={adding} onAdding={onAdding} />);
    fireEvent.change(screen.getByLabelText('Where'), { target: { value: 'project:p1' } });
    expect(onAdding).toHaveBeenLastCalledWith({ ...adding, where: 'project:p1' });
    fireEvent.change(screen.getByLabelText('Right'), { target: { value: 'reviewer' } });
    expect(onAdding).toHaveBeenLastCalledWith({ ...adding, gives: 'reviewer' });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdding).toHaveBeenLastCalledWith('add');
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0] as HTMLElement);
    expect(onAdding).toHaveBeenLastCalledWith(null);
  });
});

describe('a role’s actions', () => {
  const sheet = {
    actions,
    holders: 0,
    onName: () => {},
    onToggle: () => {},
    onUndo: () => {},
    onSave: () => {},
    onClose: () => {},
  };

  it('switches its actions by area, and resets a preset changed here', () => {
    const onToggle = vi.fn();
    const onUndo = vi.fn();
    const changed = { ...builder, edited: true };
    renderIn(
      <RoleSheet
        {...sheet}
        changing={changed}
        draft={changed.actions}
        onToggle={onToggle}
        onUndo={onUndo}
      />,
    );
    expect(screen.getByText('Projects')).toBeTruthy();
    expect(screen.getByText('projects.go_live')).toBeTruthy();
    expect(screen.getByText(/Changed for this account/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save role' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Go live' }));
    expect(onToggle).toHaveBeenCalledWith('projects.go_live', true);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onUndo).toHaveBeenCalled();
  });

  it('removes a role of the account’s own only once nobody holds it', () => {
    renderIn(<RoleSheet {...sheet} changing={reviewer} draft={reviewer.actions} holders={2} />);
    expect(screen.getByText(/2 people hold this role/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove role' }).hasAttribute('disabled')).toBe(true);
    again(<RoleSheet {...sheet} changing={reviewer} draft={reviewer.actions} holders={0} />);
    expect(screen.getByRole('button', { name: 'Remove role' }).hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('names a new role before it saves', () => {
    const onName = vi.fn();
    renderIn(<RoleSheet {...sheet} changing={null} draft={[]} onName={onName} />);
    expect(screen.getByRole('button', { name: 'Save role' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'reviewer' } });
    expect(onName).toHaveBeenCalledWith('reviewer');
    again(<RoleSheet {...sheet} changing={null} name="reviewer" draft={[]} />);
    expect(screen.getByRole('button', { name: 'Save role' }).hasAttribute('disabled')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
  });
});

describe('the scenes', () => {
  it('ask before a person’s rights change, saying what they will hold', () => {
    renderIn(
      <RightsScene
        {...data}
        person={{ userId: 'dee', draft: { role: 'builder', rights: [goLive] } }}
        asking
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Change the rights of Dee Okafor?')).toBeTruthy();
    expect(within(dialog).getByText('Role on the whole account: Builder.')).toBeTruthy();
    expect(within(dialog).getByText('Can also: Go live · Riverbend app.')).toBeTruthy();
  });

  it('show a person’s sheet or a role’s, as the props say', () => {
    renderIn(
      <RightsScene {...data} person={{ userId: 'dee', draft: { role: 'builder', rights: [] } }} />,
    );
    expect(screen.getByText('Rights of Dee Okafor')).toBeTruthy();
    again(
      <RightsScene {...data} tab="roles" role={{ key: 'builder', draft: ['projects.go_live'] }} />,
    );
    expect(screen.getByText('Role: Builder')).toBeTruthy();
    again(<RightsScene {...data} tab="roles" role={{ key: null, name: 'qa', draft: [] }} />);
    expect(screen.getByRole('dialog', { name: 'New role' })).toBeTruthy();
  });
});
