// Playbooks through the app: the playground's playbook lists and reads for the Owner, nobody else;
// machines reach both routes (offered, nothing sensitive) and no other admin route; a path is
// refused as an area; a missing folder is an empty list, and the folder is read at start. The
// module gets its routes and start check as its manifest will (the composition's lines). Made-up
// IDs only.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineProduct } from '@buffcore/config';
import { listPlaybooks, readPlaybook } from '@buffcore/contracts/automation';
import { uuidv7 } from '@buffcore/db';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { buffcoreModules } from '../index.ts';
import { playbookRoutes, playbooksPlugin } from './playbooks.ts';

const product = defineProduct({
  name: 'ops',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['ai', 'automation'],
});

const owner = actAs({ kind: 'operator', id: uuidv7(), roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });
const key = actAs({
  kind: 'client',
  id: uuidv7(),
  roles: ['owner'],
  via: 'api-key',
  credentialId: uuidv7(),
});

/** BuffCore's modules with `automation` reading `playbooksDir`, wired as its manifest will be. */
function app(playbooksDir: string) {
  const modules = buffcoreModules(product, {
    ai: { classes: { internal: { providers: ['anthropic'] } }, profiles: {} },
    automation: {
      classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
      playbooksDir,
    },
  });
  const automation = modules.find((m) => m.key === 'automation');
  if (!automation) throw new Error('automation is not composed');
  Object.assign(automation, { routes: playbookRoutes, plugin: playbooksPlugin });
  return createTestApp({ modules: [...modules], product });
}

const playground = fileURLToPath(new URL('../../../../apps/playground/playbooks', import.meta.url));

describe("the playground's playbooks", () => {
  let t: TestApp;
  const get = (url: string, headers: Record<string, string> = owner) =>
    t.server.inject({ url, headers });

  beforeAll(async () => {
    t = await app(playground);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('lists and reads for the Owner', async () => {
    const list = await get('/v1/admin/playbooks');
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ items: [{ area: 'support', title: 'Support' }] });

    const one = await get('/v1/admin/playbooks/support');
    expect(one.statusCode).toBe(200);
    const { area, title, body } = one.json();
    expect({ area, title }).toEqual({ area: 'support', title: 'Support' });
    expect(body).toMatch(/^# Support\n/);
    expect(body).toContain('## Replying to a report');
    expect(body).not.toContain('\r');
  });

  it('is for the Owner alone', async () => {
    for (const url of ['/v1/admin/playbooks', '/v1/admin/playbooks/support']) {
      expect((await get(url, support)).statusCode).toBe(403);
      expect((await get(url, {})).statusCode).toBe(401);
    }
  });

  it('refuses a path as an area, and says not found for an area with no playbook', async () => {
    for (const area of ['..%2F..%2Fpackage.json', '%2e%2e%2fsupport', '..%5Csupport', 'Support']) {
      const res = await get(`/v1/admin/playbooks/${area}`);
      expect(res.statusCode, area).toBe(400);
      expect(res.json().code).toBe('validation_failed');
    }
    const none = await get('/v1/admin/playbooks/billing');
    expect(none.statusCode).toBe(404);
    expect(none.json().code).toBe('not_found');
  });

  it('is offered to machines, named, carrying nothing sensitive', async () => {
    for (const offered of [listPlaybooks, readPlaybook]) {
      expect(offered).toMatchObject({ mcp: true, roles: ['owner'] });
      expect(offered.name).toMatch(/_playbooks?$/);
      expect('carries' in offered).toBe(false);
    }
    const list = await get('/v1/admin/playbooks', key);
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);
    expect((await get('/v1/admin/playbooks/support', key)).statusCode).toBe(200);
    // Other admin routes stay closed to a key: nothing but the offered routes opens.
    const closed = await get('/v1/admin/environment', key);
    expect(closed.statusCode).toBe(403);
    expect(closed.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
  });
});

describe('a product with no playbooks folder yet', () => {
  let t: TestApp;
  let root: string;
  let folder: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'buffcore-playbooks-app-'));
    folder = join(root, 'playbooks');
    t = await app(folder);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
    await rm(root, { recursive: true, force: true });
  });

  it('starts with an empty list, and reads the folder only at start', async () => {
    const url = '/v1/admin/playbooks';
    const empty = await t.server.inject({ url, headers: owner });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ items: [] });
    expect((await t.server.inject({ url: `${url}/support`, headers: owner })).statusCode).toBe(404);

    // A playbook added afterwards shows after a restart, not before.
    await mkdir(folder);
    await writeFile(join(folder, 'support.md'), '# Support\n');
    const still = await t.server.inject({ url, headers: owner });
    expect(still.json()).toEqual({ items: [] });
  });
});
