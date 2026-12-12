// @vitest-environment node
// Operator roles a package adds (`operatorRoles`): accepted beside the product's, listed for the
// console, given to operators and keys; unknown ones refused. A role is only a name: it opens the
// routes that name it and nothing else, never the Owner's, and no package may add `owner`,
// `admin` or `requester`. Made-up names only.

import { defineProduct } from '@buffcore/config';
import { ok, route } from '@buffcore/contracts';
import {
  type Actor,
  type App,
  BUFFCORE_VERSION,
  defineModule,
  handle,
  type ModuleManifest,
  resolveComposition,
} from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buffcoreModules } from '../index.ts';
import { actAs, createProductTestApp, MINIMAL, type TestApp } from '../testing.ts';
import { identityModule } from './manifest.ts';
import { checkOperatorRoles, knownRoles, operatorRoles } from './options.ts';

const reviewed = route({
  method: 'GET',
  path: '/v1/admin/reviews',
  response: ok,
  roles: ['reviewer'],
  name: 'list_reviews',
  description: 'Test-only: a route the reviewer role opens, and the Owner as every route.',
  closedBecause: 'Test-only',
});

const reviews = (roles: readonly string[] = ['reviewer']): ModuleManifest =>
  defineModule({
    key: 'reviews',
    description: 'Test-only: a package that adds an operator role.',
    contributes: [operatorRoles.add({ reviews: roles })],
    routes: [handle(reviewed, async () => ({ ok: true as const }))],
  });

const appOf = (modules: ModuleManifest[]) =>
  ({ modules, composition: resolveComposition({ modules }) }) as unknown as App;

describe('the registry', () => {
  it('adds a package’s roles to the Owner’s and the product’s, once each', () => {
    const shared = defineModule({
      key: 'notes',
      description: 'Test-only: a second package naming the same role.',
      contributes: [operatorRoles.add({ notes: ['reviewer'] })],
    });
    const app = appOf([identityModule({ roles: ['support'] }), reviews(), shared]);
    expect(knownRoles(app)).toEqual(['owner', 'support', 'reviewer']);
  });

  it('refuses a reserved role, or a name that isn’t one, at the start', () => {
    for (const name of ['owner', 'admin', 'requester']) {
      expect(() => appOf([identityModule(), reviews([name])])).toThrow(
        `"identity" refuses "reviews" in "identity.roles" from "reviews": "${name}" is reserved: no package adds it.`,
      );
    }
    expect(() => appOf([identityModule(), reviews(['Head Reviewer'])])).toThrow(
      '"Head Reviewer" isn\'t a role name',
    );
    expect(checkOperatorRoles([])).toBe('name at least one role');
  });
});

describe('a contributed role', () => {
  let t: TestApp;
  const product = defineProduct({
    name: 'Reviews',
    buffcore: BUFFCORE_VERSION,
    platforms: ['web'],
    locales: ['en'],
    features: ['api-keys'],
  });
  const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
  const reviewer: Actor = { kind: 'operator', id: MINIMAL.member.id, roles: ['reviewer'] };
  const get = (url: string, headers = owner) => t.server.inject({ method: 'GET', url, headers });
  const post = (url: string, payload: object) =>
    t.server.inject({ method: 'POST', url, headers: owner, payload });

  beforeAll(async () => {
    t = await createProductTestApp({
      product,
      modules: [...buffcoreModules(product, { identity: { roles: ['support'] } }), reviews()],
    });
  });
  afterAll(() => t?.close());

  it('is listed for the console, given to an operator and a key; an unknown one is refused', async () => {
    expect((await get('/v1/admin/operators')).json().availableRoles).toEqual([
      'owner',
      'support',
      'reviewer',
    ]);
    const added = await post('/v1/admin/operators', {
      email: MINIMAL.member.email,
      roles: ['reviewer'],
    });
    expect(added.json()).toEqual({ ok: true });
    const key = await post('/v1/admin/api-keys', {
      kind: 'api',
      name: 'Reviews',
      roles: ['reviewer'],
    });
    expect(key.statusCode).toBe(200);
    for (const [url, body] of [
      ['/v1/admin/operators', { email: MINIMAL.member.email, roles: ['author'] }],
      ['/v1/admin/api-keys', { kind: 'api', name: 'Other', roles: ['author'] }],
    ] as const) {
      expect((await post(url, body)).json(), url).toMatchObject({
        code: 'validation_failed',
        details: { unknownRoles: ['author'] },
      });
    }
  });

  it('opens only the routes that name it, never the Owner’s; the Owner keeps every one', async () => {
    const as = actAs(reviewer);
    expect((await get('/v1/admin/reviews', as)).json()).toEqual({ ok: true });
    for (const url of ['/v1/admin/audit', '/v1/admin/operators', '/v1/admin/rules']) {
      expect((await get(url, as)).json(), url).toMatchObject({
        code: 'forbidden',
        details: { needs: ['owner'] },
      });
    }
    expect((await get('/v1/admin/reviews')).json()).toEqual({ ok: true });
  });
});
