import { applyStep } from '@buffcore/app-shell/prototype';
import { expect, it } from 'vitest';
import { member } from './data/member.ts';
import { journeys } from './journeys.ts';
import scenes from './scenes.ts';
import { seed, states } from './seeds.ts';
import { type Page, reduce } from './store.ts';
import { activityData } from './view-data.ts';

function checkInvariants(page: Page, where: string) {
  for (const message of Object.values(page.messages)) {
    expect(
      page.people[message.personId]?.optedOut,
      `${where}: sends respect opt-out (${message.id})`,
    ).toBe(false);
  }
  const { balanceCents, entries } = activityData(page);
  let total = 0;
  for (const entry of entries) total += entry.amountCents;
  expect(balanceCents, `${where}: balance equals displayed entry history`).toBe(total);
}

it.each(states)('state $key holds the invariants', ({ key }) => {
  checkInvariants(seed(key), `state ${key}`);
});

it('prefills the saved sign-in scene and starts the live form empty', () => {
  const scene = scenes.scenes.find(({ key }) => key === 'sign-in');
  expect(scene?.props).toMatchObject({ email: member.email, password: '' });
  expect(seed('signed-out').signIn).toMatchObject({ email: '', password: '' });
});

it('uses the activity seed for the saved scene', () => {
  const scene = scenes.scenes.find(({ key }) => key === 'activity');
  expect(scene?.props).toMatchObject(activityData(seed('activity')));
});

it('keeps the balance at zero without entries and skips everyone when all opted out', () => {
  const base = seed('activity');
  const people = Object.fromEntries(
    Object.entries(base.people).map(([id, person]) => [id, { ...person, optedOut: true }]),
  );
  const page = reduce({ ...base, people, entries: {}, messages: {} }, { type: 'send-messages' });
  checkInvariants(page, 'no recipients or history');
  expect(Object.values(page.messages)).toEqual([]);
});

it.each(journeys)('journey $key holds the invariants at every step', (journey) => {
  let page = seed(journey.base);
  checkInvariants(page, `journey ${journey.key} base (${journey.base})`);
  for (const [index, step] of journey.steps.entries()) {
    const where = `journey ${journey.key} step ${index + 1} (${step.caption})`;
    page = applyStep(page, step, (current, action) => {
      const next = reduce(current, action);
      checkInvariants(next, `${where} after ${action.type}`);
      return next;
    });
    checkInvariants(page, where);
  }
});
