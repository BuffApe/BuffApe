import { PREVIEW_HEADER } from '@buffcore/contracts/content';
import { getMe } from '@buffcore/contracts/identity';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { type Actor, reachableRoutes, runAction } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import content from '../content/manifest.ts';
import inbox from '../inbox/manifest.ts';
import { Profile } from '../profiles/entities.ts';
import { profilesModule } from '../profiles/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';

const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const tokenPath = '/v1/admin/preview-tokens';
const tokenAction = 'content.create_preview_token';
const settings = { grade: 3 };

describe('getMe preview settings stay synthetic and operator-started', () => {
  let t: TestApp;
  const mint = (profileId: string) =>
    t.server.inject({
      method: 'POST',
      url: tokenPath,
      headers: actAs(owner),
      payload: { profileId },
    });
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identity,
        audit,
        inbox,
        content,
        profilesModule({
          displayPrefix: 'T',
          settings: z.object({ grade: z.number().default(3) }),
          settingsKind: 'learning_record',
        }),
      ],
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  it('deliberately declares no carries on /v1/me', () => {
    // docs/PRIVACY_SECURITY.md#sensitive-marks: only an operator's test preview has settings.
    const route = t.app.modules
      .find((m) => m.key === 'identity')
      ?.routes?.find(({ route }) => route.name === getMe.name)?.route;
    expect(route).toBeDefined();
    expect(route?.carries ?? []).toEqual([]);
  });

  it.each(['test', 'non-test', 'deleted'] as const)(
    'returns settings only while the preview profile is live and test: %s',
    async (state) => {
      const em = t.app.orm.em.fork();
      const profile = em.create(Profile, {
        id: uuidv7(),
        displayId: `T-${uuidv7()}`,
        accountId: null,
        displayName: 'Synthetic preview',
        locale: 'en',
        settings,
        isTest: true,
      });
      await em.flush();
      const minted = await mint(profile.id);
      expect(minted.statusCode, minted.body).toBe(200);
      if (state === 'non-test') {
        profile.isTest = false;
        profile.accountId = MINIMAL.account.id;
      }
      if (state === 'deleted') profile.deletedAt = new Date();
      await em.flush();
      const me = await t.server.inject({
        url: '/v1/me',
        headers: { [PREVIEW_HEADER]: minted.json().token },
      });
      expect(me.statusCode, me.body).toBe(200);
      expect(me.json()).toMatchObject({ user: { id: owner.id }, operator: null, accounts: [] });
      expect(me.json().preview).toEqual(
        state === 'test'
          ? {
              profile: { id: profile.id, displayName: profile.displayName, locale: 'en', settings },
            }
          : {},
      );
      const again = await mint(profile.id);
      expect(again.statusCode, again.body).toBe(state === 'test' ? 200 : 400);
      if (state !== 'test') expect(again.json().code).toBe('preview_profile');
      const ordinary = await t.server.inject({ url: '/v1/me', headers: actAs(owner) });
      expect(ordinary.statusCode).toBe(200);
      expect(ordinary.json()).not.toHaveProperty('preview');
    },
  );

  it.each<[string, Actor]>([
    [
      'API key',
      { kind: 'client', id: owner.id, roles: ['owner'], via: 'api-key', credentialId: uuidv7() },
    ],
    ['machine key', { kind: 'machine', id: uuidv7(), accountId: MINIMAL.account.id }],
    ['agent', { kind: 'agent', id: 'preview-agent' }],
    ['member', { kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] }],
    ['MCP operator', { ...owner, via: 'mcp', credentialId: uuidv7() }],
  ])('refuses a preview token to %s at HTTP and internal doors', async (_name, actor) => {
    const refused = await t.server.inject({
      method: 'POST',
      url: tokenPath,
      headers: actAs(actor),
      payload: {},
    });
    expect(refused.statusCode, refused.body).toBe(403);
    expect(refused.json().code).toBe('forbidden');
    expect(reachableRoutes(t.app, actor).map((r) => r.key)).not.toContain(tokenAction);
    await expect(runAction(t.app.ctx({ actor }), tokenAction, { body: {} })).rejects.toMatchObject({
      code: 'forbidden',
      status: 403,
    });
  });
});
