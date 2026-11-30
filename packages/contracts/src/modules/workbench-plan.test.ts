import { describe, expect, it } from 'vitest';
import {
  BRAND_DIRECTIONS,
  brandApprovalBody,
  changeNeedsPrototype,
  changePlacesApprovalBody,
  planFactsSchema,
} from './workbench-plan.ts';
import { canApprovePlaces } from './workbench-viewer.ts';

describe('brand approval requests', () => {
  it.each(BRAND_DIRECTIONS)('accepts the shipped direction %s', (direction) => {
    expect(brandApprovalBody.parse({ kind: 'brand', direction, fingerprint: 'shown' })).toEqual({
      kind: 'brand',
      direction,
      fingerprint: 'shown',
    });
  });

  it.each(['unknown', '__proto__', 'soft:injected', '<script>text</script>', ' soft '])(
    'refuses a direction outside the shipped keys: %s',
    (direction) => {
      expect(
        brandApprovalBody.safeParse({ kind: 'brand', direction, fingerprint: 'shown' }).success,
      ).toBe(false);
    },
  );
});

const plan = { brief: null, milestones: [], changes: [], journeys: [], brand: null };

it('keeps Structure additive and carries draft rows, notes and a refusal', () => {
  expect(planFactsSchema.parse(plan)).toEqual(plan);
  expect(planFactsSchema.parse({ ...plan, structure: null }).structure).toBeNull();
  const structure = {
    rows: [{ section: 'Home', screen: '/', who: 'members', place: 'app', main: true }],
    notes: ['Phone: tabs; wider: rail.'],
  };
  expect(planFactsSchema.parse({ ...plan, structure }).structure).toEqual(structure);
  const refused = { rows: [], notes: [], problem: 'Archive needs a first screen.' };
  expect(planFactsSchema.parse({ ...plan, structure: refused }).structure).toEqual(refused);
  expect(
    planFactsSchema.safeParse({ ...plan, structure: { ...structure, notes: 3 } }).success,
  ).toBe(false);
  expect(
    planFactsSchema.safeParse({
      ...plan,
      structure: { ...structure, rows: [{ ...structure.rows[0], main: 'yes' }] },
    }).success,
  ).toBe(false);
});

it('FU51 carries an optional DESIGN.md direction and refuses non-text directions', () => {
  const facts = { ...plan, themeDirection: 'Warm and human' };
  expect(planFactsSchema.parse(facts)).toEqual(facts);
  expect(planFactsSchema.safeParse({ ...plan, themeDirection: 3 }).success).toBe(false);
});

it('FU30 preserves the optional product voice and refuses non-text voices', () => {
  const facts = { ...plan, themeVoice: 'Warm, grounded and direct.' };
  expect(planFactsSchema.parse(facts)).toEqual(facts);
  expect(planFactsSchema.safeParse({ ...plan, themeVoice: 3 }).success).toBe(false);
});

it('keeps older plan producers valid without a theme fact', () => {
  expect(planFactsSchema.parse(plan)).toEqual(plan);
});

it('FU23 retains optional changed-brand and resolved product-color facts', () => {
  const facts = {
    ...plan,
    theme: 'neutral',
    brandChanged: true,
    themeColors: { 'brand-solid': '#a64b36', 'brand-tint': '#f9eee9' },
    themeFingerprint: 'shown',
  };
  expect(planFactsSchema.parse(facts)).toEqual(facts);
  expect(planFactsSchema.parse({ ...facts, brandChanged: false }).brandChanged).toBe(false);
});

it.each([undefined, '', 3])(
  'requires a non-empty brand approve fingerprint (%j)',
  (fingerprint) => {
    expect(
      brandApprovalBody.safeParse({ kind: 'brand', direction: 'neutral', fingerprint }).success,
    ).toBe(false);
  },
);

it.each([{ brandChanged: 'true' }, { themeColors: [] }, { themeColors: { 'brand-solid': 3 } }])(
  'FU23 rejects invalid brand display facts %j',
  (invalid) => {
    expect(planFactsSchema.safeParse({ ...plan, ...invalid }).success).toBe(false);
  },
);

it.each(['neutral', 'soft'])('retains the starter theme fact %s', (theme) => {
  expect(planFactsSchema.parse({ ...plan, theme }).theme).toBe(theme);
});

it('rejects a non-text theme fact', () => {
  expect(planFactsSchema.safeParse({ ...plan, theme: true }).success).toBe(false);
});

it('U4 retains journey steps keyed by name and accepts older facts without them', () => {
  const journey = { role: 'Member', where: 'app', names: ['Write'] };
  expect(planFactsSchema.parse({ ...plan, journeys: [journey] }).journeys).toEqual([journey]);
  const withSteps = { ...journey, steps: { Write: ['Open', 'Act', 'Confirm'] } };
  expect(planFactsSchema.parse({ ...plan, journeys: [withSteps] }).journeys).toEqual([withSteps]);
  expect(
    planFactsSchema.safeParse({
      ...plan,
      journeys: [{ ...journey, steps: { Write: [true] } }],
    }).success,
  ).toBe(false);
});

const change = {
  id: 'C-002',
  title: 'Read',
  milestone: 'First',
  type: 'feature',
  dependsOn: [],
  touches: [],
  branch: 'change/C-002-read',
  state: 'planned',
};

it('carries optional places facts and keeps older plan clients and producers valid', () => {
  const old = planFactsSchema.shape.changes.element.omit({ places: true });
  const places = {
    revision: 'a'.repeat(64),
    grants: [
      {
        extension: 'notes',
        package: '@sample/notes',
        reads: ['title'],
        host: 'tabs:work',
        approved: false,
      },
    ],
  };
  expect(planFactsSchema.parse({ ...plan, changes: [change] }).changes).toEqual([change]);
  const parsed = planFactsSchema.parse({ ...plan, changes: [{ ...change, places }] }).changes;
  expect(parsed).toEqual([{ ...change, places }]);
  expect(old.array().parse(parsed)).toEqual([change]);
  expect(
    planFactsSchema.shape.changes.element.safeParse({
      ...change,
      places: { ...places, grants: [{ ...places.grants[0], approved: 'yes' }] },
    }).success,
  ).toBe(false);
});

it('accepts only a planned change identifier in a change places approval request', () => {
  const body = { kind: 'places', change: 'C-012' };
  expect(changePlacesApprovalBody.parse(body)).toEqual(body);
  expect(changePlacesApprovalBody.safeParse({ ...body, by: 'person' }).success).toBe(false);
  expect(changePlacesApprovalBody.safeParse({ ...body, change: '../main' }).success).toBe(false);
});

it('requires the seat person and the places approval right', () => {
  const person = { own: true, role: 'owner', name: 'Person' };
  expect(canApprovePlaces({ ...person, rights: 'all' })).toBe(true);
  expect(canApprovePlaces({ ...person, rights: ['approve:data'] })).toBe(true);
  expect(canApprovePlaces({ ...person, rights: ['approve:brand'] })).toBe(false);
  expect(canApprovePlaces({ ...person, own: false, rights: 'all' })).toBe(false);
  expect(canApprovePlaces(undefined)).toBe(false);
});
it('accepts old plan facts and lets an old client strip the main history facts', () => {
  const oldSchema = planFactsSchema.shape.changes.element.omit({
    completedOnMain: true,
    latestPrototypeOnMain: true,
  });
  expect(planFactsSchema.parse({ ...plan, changes: [change] }).changes).toEqual([change]);
  for (const latestPrototypeOnMain of [true, false, null]) {
    const extended = { ...change, completedOnMain: true, latestPrototypeOnMain };
    const parsed = planFactsSchema.parse({ ...plan, changes: [extended] }).changes;
    expect(parsed).toEqual([extended]);
    expect(oldSchema.array().parse(parsed)).toEqual([change]);
  }
  expect(
    planFactsSchema.safeParse({ ...plan, changes: [{ ...change, latestPrototypeOnMain: 'yes' }] })
      .success,
  ).toBe(false);
});

it('a change needs its prototype unless it says noScreens: true, exactly', () => {
  expect(changeNeedsPrototype({ noScreens: true })).toBe(false);
  for (const noScreens of [false, 'true', 1, null, undefined, [true]])
    expect(changeNeedsPrototype({ noScreens })).toBe(true);
  expect(changeNeedsPrototype({})).toBe(true);
  expect(changeNeedsPrototype(undefined)).toBe(true);
  expect(
    planFactsSchema.parse({ ...plan, changes: [{ ...change, noScreens: true }] }).changes[0],
  ).toMatchObject({ noScreens: true });
  for (const noScreens of [false, 'true'])
    expect(
      planFactsSchema.safeParse({ ...plan, changes: [{ ...change, noScreens }] }).success,
    ).toBe(false);
});
it('U13 accepts older changes and retains optional read-only detail and unsaved files', () => {
  expect(planFactsSchema.parse({ ...plan, changes: [change] }).changes).toEqual([change]);
  const detail = {
    ...change,
    file: 'plan/changes/C-002-read.md',
    steps: ['Open the list'],
    done: ['pnpm verify'],
  };
  const facts = { ...plan, changes: [detail], unsaved: ['plan/brief.md'] };
  expect(planFactsSchema.parse(facts)).toEqual(facts);
  expect(planFactsSchema.parse({ ...plan, unsaved: [] }).unsaved).toEqual([]);
});
it.each([{ file: 2 }, { steps: [true] }, { done: 'pnpm verify' }])(
  'U13 rejects invalid change detail %j',
  (invalid) => {
    expect(
      planFactsSchema.safeParse({ ...plan, changes: [{ ...change, ...invalid }] }).success,
    ).toBe(false);
  },
);
it('U13 rejects a non-list or non-text unsaved fact', () => {
  for (const unsaved of ['plan/brief.md', [false]])
    expect(planFactsSchema.safeParse({ ...plan, unsaved }).success).toBe(false);
});
