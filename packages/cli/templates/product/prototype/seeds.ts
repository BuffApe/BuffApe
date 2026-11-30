import { entries, messages } from './data/activity.ts';
import { member, person } from './data/member.ts';
import { emptyForm, type Page, type Screen } from './store.ts';

/** The states the panel offers. */
export type State = 'signed-out' | 'home' | 'settings' | 'wrong-password' | 'activity';

export const START: State = 'signed-out';

const screens: Record<State, Screen> = {
  'signed-out': 'sign-in',
  home: 'home',
  settings: 'settings',
  'wrong-password': 'sign-in',
  activity: 'activity',
};

export const states = [
  { key: 'signed-out', label: 'prototype.state.signedOut', group: 'prototype.group.door' },
  { key: 'home', label: 'prototype.state.home', group: 'prototype.group.member' },
  { key: 'settings', label: 'prototype.state.settings', group: 'prototype.group.member' },
  { key: 'wrong-password', label: 'prototype.state.wrongPassword', group: 'prototype.group.door' },
  { key: 'activity', label: 'prototype.activity.title', group: 'prototype.group.member' },
] as const;

function byId<Row extends { id: string }>(rows: readonly Row[]): Record<string, Row> {
  return Object.fromEntries(rows.map((row) => [row.id, { ...row }]));
}

/** A page for one named state, fresh each time it is picked. */
export function seed(state: State): Page {
  return {
    screen: screens[state],
    personId: state === 'signed-out' || state === 'wrong-password' ? undefined : member.id,
    signIn:
      state === 'wrong-password'
        ? {
            ...emptyForm,
            email: member.email,
            password: 'not-the-password',
            error: 'wrong-password',
          }
        : { ...emptyForm },
    people: byId(person),
    messages: byId(messages),
    entries: byId(entries),
  };
}
