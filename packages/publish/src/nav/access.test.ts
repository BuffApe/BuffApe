// @vitest-environment node
// Who may change the navigation (contract 4's `update_navigation`: editors and up, high risk): a
// writer is refused and an editor allowed, both may read it; a key or an MCP client carrying the
// editor role meets Draft, so its change waits for a person; each change is audited with the menu
// it replaced.

import { AuditLog } from '@buffcore/modules/audit';
import { actAs, type TestApp } from '@buffcore/modules/testing';
import type { Actor } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiKey, createApp, editor, owner, viaMcp, writer } from '../access/test/app.ts';

const URL = '/v1/admin/ext/publish/navigation';

describe('who may change the navigation', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  const revision = async (): Promise<string | null> => {
    const res = await t.server.inject({ method: 'GET', url: URL, headers: actAs(owner) });
    return res.json().menus.find((m: { key: string }) => m.key === 'footer')?.revision ?? null;
  };
  const save = async (actor: Actor, label: string) =>
    t.server.inject({
      method: 'PUT',
      url: URL,
      headers: actAs(actor),
      payload: {
        key: 'footer',
        locale: 'en',
        revision: await revision(),
        navigation: { links: [{ label, href: '/privacy' }] },
      },
    });

  it('refuses a writer and lets an editor change it', async () => {
    expect((await save(writer, 'Mine')).statusCode).toBe(403);
    expect(await revision()).toBeNull();
    const res = await save(editor, 'Privacy');
    expect(res.statusCode).toBe(200);
    expect(res.json().navigation.links).toEqual([{ label: 'Privacy', href: '/privacy' }]);
  });

  it('lets writers and editors read it', async () => {
    for (const actor of [writer, editor]) {
      const res = await t.server.inject({ method: 'GET', url: URL, headers: actAs(actor) });
      expect(res.statusCode).toBe(200);
      expect(res.json().menus).toHaveLength(1);
    }
  });

  it('makes a machine’s change wait for a person (Draft)', async () => {
    for (const actor of [apiKey(['editor']), viaMcp(editor)]) {
      const res = await save(actor, 'Machine');
      expect(res.statusCode).toBe(202);
      const draft = await t.server.inject({
        method: 'GET',
        url: `/v1/admin/automation/drafts/${res.json().waiting.itemId}`,
        headers: actAs(owner),
      });
      expect(draft.json()).toMatchObject({
        action: 'publish.update_navigation',
        title: 'Change a menu',
        effects: ['The menu changes on every page in this language at once.'],
        undo: 'Change the menu back to the one this change’s line in the audit log keeps.',
      });
    }
    expect((await save(apiKey(['writer']), 'Machine')).statusCode).toBe(403);
    const res = await t.server.inject({ method: 'GET', url: URL, headers: actAs(owner) });
    expect(res.json().menus[0].navigation.links[0].label).toBe('Privacy');
  });

  it('audits each change as publish.update_navigation', async () => {
    const lines = await t.app.orm.em.fork().find(AuditLog, { action: 'publish.update_navigation' });
    expect(lines.map((l) => [l.actorId, l.result])).toContainEqual([editor.id, 'ok']);
    // The first save replaced no menu; the next keeps the one it replaced, to put back.
    expect(lines.map((l) => l.detail?.before)).toContainEqual(null);
    expect((await save(editor, 'Terms')).statusCode).toBe(200);
    const after = await t.app.orm.em.fork().find(AuditLog, { action: 'publish.update_navigation' });
    expect(after.map((l) => l.detail)).toContainEqual({
      key: 'footer',
      locale: 'en',
      before: { links: [{ label: 'Privacy', href: '/privacy' }] },
    });
  });
});
