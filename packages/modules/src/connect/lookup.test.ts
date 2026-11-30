// The display-ID lookup: the record a display ID names, as its type and ID only, whichever module
// owns it; offered to machines, for the Owner. Made-up IDs and names only.
import { uuidv7 } from '@buffcore/db';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ContentSet } from '../content/entities.ts';
import content from '../content/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { identityModule } from '../identity/manifest.ts';
import { InboxItem } from '../inbox/entities.ts';
import { inboxModule } from '../inbox/manifest.ts';
import { Profile } from '../profiles/entities.ts';
import { profilesModule } from '../profiles/manifest.ts';
import { connectModule } from './manifest.ts';

const OWNER = uuidv7();
const owner = actAs({ kind: 'operator', id: OWNER, roles: ['owner'] });
const mcp = actAs({
  kind: 'operator',
  id: OWNER,
  roles: ['owner'],
  via: 'mcp',
  credentialId: OWNER,
});

describe('the display-ID lookup', () => {
  let t: TestApp;
  const ids = { account: uuidv7(), profile: uuidv7(), item: uuidv7(), set: uuidv7() };
  const lookUp = (displayId: string, headers: Record<string, string> = owner) =>
    t.server.inject({ url: `/v1/admin/display-ids/${encodeURIComponent(displayId)}`, headers });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        inboxModule(),
        content,
        profilesModule({ displayPrefix: 'L', settings: z.object({}) }),
        connectModule(),
      ],
      product: { buffcore: '0.6.0', features: ['profiles', 'mcp-server'] },
    });
    const em = t.app.orm.em.fork();
    em.create(Account, { id: ids.account, displayId: 'H-HOME42', kind: 'household' });
    em.create(Profile, {
      id: ids.profile,
      displayId: 'L-KID042',
      accountId: ids.account,
      displayName: 'Ana Example',
      locale: 'en',
      settings: {},
    });
    em.create(InboxItem, {
      id: ids.item,
      displayId: 'IN-7KQ2MD',
      kind: 'flag',
      subject: 'A made-up flag',
      ref: `profile:${ids.profile}`,
      detail: {},
    });
    em.create(ContentSet, {
      id: ids.set,
      displayId: 'CS-SET042',
      kind: 'tip',
      title: 'Tips',
      createdBy: OWNER,
    });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('answers the type and ID of the record a display ID names, and nothing else', async () => {
    const found = {
      'H-HOME42': { type: 'account', id: ids.account },
      'L-KID042': { type: 'profile', id: ids.profile },
      'IN-7KQ2MD': { type: 'inbox_item', id: ids.item },
      'CS-SET042': { type: 'content_set', id: ids.set },
    };
    for (const [displayId, target] of Object.entries(found)) {
      expect((await lookUp(displayId)).json(), displayId).toEqual(target);
    }
    // As a person writes it: in small letters, with spaces around.
    expect((await lookUp(' l-kid042 ')).json()).toEqual(found['L-KID042']);
  });

  it('is offered to machines, for the Owner only', async () => {
    expect((await lookUp('IN-7KQ2MD', mcp)).json()).toEqual({ type: 'inbox_item', id: ids.item });
    const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });
    expect((await lookUp('IN-7KQ2MD', support)).statusCode).toBe(403);
    expect((await lookUp('IN-7KQ2MD', {})).statusCode).toBe(401);
  });

  it('is not found for a display ID no record has, and refuses what is not one', async () => {
    expect((await lookUp('IN-NOPE00')).json()).toMatchObject({ code: 'not_found' });
    for (const bad of ['IN7KQ2MD', 'IN-', '../IN-7KQ2MD', `IN-${'X'.repeat(64)}`]) {
      expect((await lookUp(bad)).json(), bad).toMatchObject({ code: 'validation_failed' });
    }
  });
});
