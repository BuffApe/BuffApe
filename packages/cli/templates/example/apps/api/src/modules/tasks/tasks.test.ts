import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from '../../app.ts';
import { deleteTasks, exportTasks } from './manifest.ts';

describe('tasks', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp(composition);
  });
  afterAll(async () => t?.close());

  const call = (method: 'GET' | 'POST', url: string, headers = actAs(member), payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });

  it("keeps a member's tasks in their account, and shows every account's to operators", async () => {
    const added = await call('POST', '/v1/tasks', actAs(member), { title: 'Call the plumber' });
    expect(added.json().title).toBe('Call the plumber');
    expect((await call('GET', '/v1/tasks')).json().items).toEqual([added.json()]);

    const all = await call('GET', '/v1/admin/tasks', actAs(owner));
    expect(all.json().items).toEqual([added.json()]);
    // A member has no operator role.
    expect((await call('GET', '/v1/admin/tasks')).statusCode).toBe(403);
    // An operator passes a signed-in route's check but acts for no account: an empty list, no create.
    expect((await call('GET', '/v1/tasks', actAs(owner))).json().items).toEqual([]);
    expect((await call('POST', '/v1/tasks', actAs(owner), { title: 'x' })).statusCode).toBe(403);
  });

  it('refuses an empty title and a caller who is not signed in', async () => {
    expect((await call('POST', '/v1/tasks', actAs(member), { title: ' ' })).statusCode).toBe(400);
    expect((await call('GET', '/v1/tasks', {})).statusCode).toBe(401);
  });

  it("exports the account's tasks, and deletes them with the account", async () => {
    const ctx = t.app.ctx({ actor: null });
    const accountId = MINIMAL.account.id;
    const exported = await exportTasks(ctx, { accountId });
    expect(exported.json['tasks/tasks.json']).toHaveLength(1);
    await deleteTasks(ctx, { accountId });
    expect((await call('GET', '/v1/tasks')).json().items).toEqual([]);
  });
});
