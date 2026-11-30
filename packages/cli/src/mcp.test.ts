import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProductTestApp } from '@buffcore/modules/testing';
import type { TestApp } from '@buffcore/server/testing';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_TOOLS } from './commands/mcp.ts';
import { findRoot, loadComposition } from './project.ts';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'ape.mjs');
const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** `ape mcp`, driven the way a coding agent drives it: over stdio with the official client. */
describe('ape mcp', () => {
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  let t: TestApp;

  // The playground on its own throwaway database, migrated and seeded: no `.env` is read for what
  // `ape mcp` needs (its environment wins over a file's), so the test runs in any checkout.
  beforeAll(async () => {
    t = await createProductTestApp(await loadComposition(findRoot(repo)));
    const { env } = t.app;
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [cli, 'mcp'],
        cwd: repo,
        env: {
          ...process.env,
          APE_ENV: 'development',
          DATABASE_URL: env.DATABASE_URL,
          REDIS_URL: env.REDIS_URL,
          APE_AUTH_SECRET: env.APE_AUTH_SECRET,
          APE_ENCRYPTION_KEY: env.APE_ENCRYPTION_KEY,
        } as Record<string, string>,
        stderr: 'pipe',
      }),
    );
  }, 120_000);
  afterAll(async () => {
    await client.close();
    await t?.close();
  });

  const textOf = (result: Awaited<ReturnType<Client['callTool']>>) =>
    (result.content as { type: string; text: string }[])[0]?.text ?? '';

  it("offers the building tools, and the chain's", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...MCP_TOOLS].sort());
    expect(MCP_TOOLS).toEqual(
      expect.arrayContaining([
        'app_inventory',
        'change_from_error',
        'db_query',
        'db_schema',
        'recent_errors',
        'run_tests',
        'search_docs',
        'change_show',
        'change_check',
        'design_check',
        'design_diff',
        'prototype_snapshot',
        'prototype_data',
        'services_list',
        'server_deploy',
      ]),
    );
    const deploy = tools.find((t) => t.name === 'server_deploy');
    expect(deploy?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    const change = tools.find((t) => t.name === 'change_check');
    expect(change?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(change?._meta).toEqual({ 'anthropic/requiresUserInteraction': true });
    expect(deploy?._meta?.['anthropic/requiresUserInteraction']).toBeUndefined();
    expect(tools.find((t) => t.name === 'search_docs')?.description).toContain('node_modules');
  });

  it("runs the chain's commands and returns their JSON", { timeout: 60_000 }, async () => {
    const services = JSON.parse(
      textOf(await client.callTool({ name: 'services_list', arguments: {} })),
    );
    expect(services.ok).toBe(true);
    const changes = JSON.parse(
      textOf(await client.callTool({ name: 'change_show', arguments: {} })),
    );
    expect(changes).toHaveProperty('ok');
    const refused = await client.callTool({
      name: 'design_diff',
      arguments: { against: '--exec=x' },
    });
    expect(refused.isError).toBe(true);
  });

  it('reads the app inventory and the schema', async () => {
    const inventory = JSON.parse(
      textOf(await client.callTool({ name: 'app_inventory', arguments: {} })),
    );
    expect(inventory.product.name).toBe('playground');
    expect(inventory.modules.map((m: { key: string }) => m.key)).toContain('notes');
    const ops = inventory.modules.find((m: { key: string }) => m.key === 'ops');
    expect(ops.routes).toContainEqual(
      expect.objectContaining({ path: '/v1/admin/ops/switches/:switch/off', name: 'switch_off' }),
    );
    const schema = JSON.parse(textOf(await client.callTool({ name: 'db_schema', arguments: {} })));
    expect(Object.keys(schema)).toEqual(
      expect.arrayContaining(['users', 'audit_log', 'ai_calls', 'notes']),
    );
  });

  it('runs read-only queries and refuses writes', async () => {
    const rows = JSON.parse(
      textOf(
        await client.callTool({
          name: 'db_query',
          arguments: { sql: 'select count(*)::int as n from users' },
        }),
      ),
    );
    expect(rows[0].n).toBeGreaterThan(0);
    expect(
      textOf(await client.callTool({ name: 'db_query', arguments: { sql: 'delete from users' } })),
    ).toMatch(/Only one SELECT/);
    const sneaky = await client.callTool({
      name: 'db_query',
      arguments: { sql: 'with x as (delete from notes returning 1) select * from x' },
    });
    expect(sneaky.isError || /read-only/i.test(textOf(sneaky))).toBe(true);
  });

  it('writes a fix change only from an error group that exists, named by its id', async () => {
    const bad = await client.callTool({ name: 'change_from_error', arguments: { group: 'x' } });
    expect(textOf(bad)).toMatch(/a UUID/);
    const group = '00000000-0000-4000-8000-000000000000';
    const none = await client.callTool({ name: 'change_from_error', arguments: { group } });
    expect(textOf(none)).toMatch(/No error group/);
    const recent = await client.callTool({ name: 'recent_errors', arguments: { limit: 1 } });
    expect(recent.isError).toBeFalsy();
  });

  it('says where each module is defined and lists the screens', async () => {
    const inventory = JSON.parse(
      textOf(await client.callTool({ name: 'app_inventory', arguments: {} })),
    );
    const notes = inventory.modules.find((m: { key: string }) => m.key === 'notes');
    expect(notes.file).toBe('apps/playground/src/modules/notes/manifest.ts');
    expect(inventory.screens.admin.length).toBeGreaterThan(0);
  });

  it('searches the docs', async () => {
    expect(
      textOf(
        await client.callTool({
          name: 'search_docs',
          arguments: { query: 'one action, four doors' },
        }),
      ),
    ).toMatch(/\.md:\d+: \[product\]/);
  });
});

/** With no services running (closed ports): the inventory and the docs still answer. */
describe('ape mcp without services', () => {
  const client = new Client({ name: 'test-agent', version: '1.0.0' });

  beforeAll(async () => {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [cli, 'mcp'],
        cwd: repo,
        env: {
          ...process.env,
          APE_ENV: 'development',
          DATABASE_URL: 'postgres://buffcore:buffcore-dev@127.0.0.1:1/buffcore',
          REDIS_URL: 'redis://127.0.0.1:1',
          APE_AUTH_SECRET: 'test-only-auth-secret-0123456789abcdef',
          APE_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
        } as Record<string, string>,
        stderr: 'pipe',
      }),
    );
  }, 60_000);
  afterAll(async () => client.close());

  const textOf = (result: Awaited<ReturnType<Client['callTool']>>) =>
    (result.content as { type: string; text: string }[])[0]?.text ?? '';

  // Calls into a spawned `ape mcp`: well under a second alone, slower on a loaded machine.
  it('answers the inventory and the docs, and says the database is unreachable', {
    timeout: 30_000,
  }, async () => {
    const inventory = textOf(await client.callTool({ name: 'app_inventory', arguments: {} }));
    expect(JSON.parse(inventory).product.name).toBe('playground');
    const docs = textOf(
      await client.callTool({ name: 'search_docs', arguments: { query: 'four doors' } }),
    );
    expect(docs).toMatch(/\.md:\d+: \[product\]/);
    const schema = await client.callTool({ name: 'db_schema', arguments: {} });
    expect(schema.isError).toBeFalsy();
    expect(textOf(schema)).toMatch(/127\.0\.0\.1:1 isn't reachable/);
  });
});
