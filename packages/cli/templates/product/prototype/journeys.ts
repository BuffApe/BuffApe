/**
 * The prototype's journeys: a base state and the actions from it, each step landing on a real
 * screen. They mirror `plan/journeys.md`; a branch that matters is another state or journey.
 */
import type { PrototypeJourney } from '@buffcore/app-shell/prototype';
import { member } from './data/member.ts';
import type { State } from './seeds.ts';
import { type Action, type Screen, samplePassword } from './store.ts';

export const journeys: readonly PrototypeJourney<State, Screen, Action>[] = [
  {
    key: 'j1',
    title: 'prototype.journey.firstRun',
    role: 'prototype.role.member',
    base: 'signed-out',
    steps: [
      {
        screen: 'sign-in',
        caption: 'prototype.journey.firstRun.one',
        actions: [{ type: 'email', email: member.email }],
      },
      {
        screen: 'sign-in',
        caption: 'prototype.journey.firstRun.two',
        actions: [{ type: 'password', password: 'not-the-password' }, { type: 'sign-in-started' }],
      },
      {
        screen: 'home',
        caption: 'prototype.journey.firstRun.three',
        actions: [{ type: 'password', password: samplePassword }, { type: 'sign-in-started' }],
      },
    ],
  },
  {
    key: 'j2',
    title: 'prototype.journey.language',
    role: 'prototype.role.member',
    base: 'home',
    steps: [
      {
        screen: 'settings',
        caption: 'prototype.journey.language.one',
        actions: [{ type: 'go', screen: 'settings' }],
      },
      {
        screen: 'settings',
        caption: 'prototype.journey.language.two',
        actions: [],
        look: { locale: 'es' },
      },
      {
        screen: 'home',
        caption: 'prototype.journey.language.three',
        actions: [{ type: 'go', screen: 'home' }],
      },
    ],
  },
  {
    key: 'j3',
    title: 'prototype.journey.activity',
    role: 'prototype.role.owner',
    base: 'activity',
    steps: [
      {
        screen: 'activity',
        caption: 'prototype.journey.activity.review',
        actions: [],
      },
      {
        screen: 'activity',
        caption: 'prototype.journey.activity.send',
        actions: [{ type: 'send-messages' }],
      },
      {
        screen: 'activity',
        caption: 'prototype.journey.activity.credit',
        actions: [{ type: 'record-credit' }],
      },
    ],
  },
];
