import { createRequire } from 'node:module';
import { findPeople } from '@buffcore/modules/identity';
import { drainJobs } from '@buffcore/server/testing';
import { expect, it, vi } from 'vitest';
import { closeFounder, founderApp, ownerHeaders } from './evals/founder-app.ts';
import { founderToken } from './evals/founder-oauth.ts';
import { campaignMail } from './evals/founder-outcome.ts';
import { exampleBody, RESPONDENTS } from './modules/intake/example.ts';

// Each test boots a whole app with its seeds: give it the time a busy 4-core server needs.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

// The MCP server already installs the SDK. Use that same installed version, without installing
// or adding a second dependency just for this product eval.
const sdk = createRequire(import.meta.resolve('@buffcore/modules'));
const { Client } = sdk('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = sdk('@modelcontextprotocol/sdk/client/streamableHttp.js');
const json = (result: { content: { text: string }[] }) =>
  JSON.parse(result.content[0]?.text ?? 'null');

it('an outside MCP SDK client reads the form and waits in Approvals before the same people get email', async () => {
  const t = await founderApp();
  const client = new Client({ name: 'AO6 eval', version: '1.0.0' });
  try {
    const { token, clientId } = await founderToken(t);
    await t.server.listen({ port: 8606, host: '127.0.0.1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${t.app.env.APE_API_URL}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((tool: { name: string }) => tool.name)).toEqual(
      expect.arrayContaining([
        'intake_list_answers',
        'intake_email_members',
        'connect_describe_product',
        'connect_list_reachable',
      ]),
    );
    const answers = json(
      await client.callTool({
        name: 'intake_list_answers',
        arguments: { query: { frequency: 'weekly', limit: 100 } },
      }),
    );
    expect(answers.items.map((r: { userId: string }) => r.userId).sort()).toEqual(
      RESPONDENTS.filter((r) => r.frequency === 'weekly')
        .map((r) => r.userId)
        .sort(),
    );
    const product = json(
      await client.callTool({ name: 'connect_describe_product', arguments: {} }),
    );
    expect(product.channels).toContainEqual(
      expect.objectContaining({ key: 'email', consent: 'intake_email' }),
    );
    const agreed: string[] = [];
    for (const r of answers.items) {
      const result = json(
        await client.callTool({
          name: 'connect_list_reachable',
          arguments: {
            params: { accountId: r.accountId, userId: r.userId },
          },
        }),
      );
      if (result.channels.includes('email')) agreed.push(r.userId);
    }
    expect(agreed.sort()).toEqual(exampleBody().recipients.sort());
    const result = await client.callTool({
      name: 'intake_email_members',
      arguments: {
        body: { ...exampleBody(), recipients: agreed },
      },
    });
    expect(result.isError).not.toBe(true);
    const waiting = json(result).waiting;
    expect(waiting.itemId).toEqual(expect.any(String));
    await drainJobs(t.app);
    expect(campaignMail(t)).toHaveLength(0);
    const review = await t.server.inject({
      url: `/v1/admin/automation/drafts/${waiting.itemId}`,
      headers: ownerHeaders,
    });
    expect(review.statusCode, review.body).toBe(200);
    expect(review.json()).toMatchObject({
      effects: [t.app.i18n.t('en', 'intake.effects.email')],
      undo: null,
      heldBy: { do: 'approve', edit: false },
    });
    const approved = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/approvals/${waiting.itemId}/approve`,
      headers: ownerHeaders,
      payload: {},
    });
    expect(approved.statusCode, approved.body).toBe(200);
    expect(approved.json()).toEqual({ resolution: 'approved' });
    await drainJobs(t.app);
    const people = await findPeople(t.app.orm.em.fork(), exampleBody().recipients);
    expect(
      campaignMail(t)
        .map((m) => m.to)
        .sort(),
    ).toEqual(people.map((p) => p.email).sort());
    const audit = await t.app.orm.em
      .fork()
      .execute<{ via: string; detail: Record<string, unknown> }[]>(
        'select via, detail from audit_log where action = ?',
        ['intake.email_members'],
      );
    expect(audit).toContainEqual(
      expect.objectContaining({
        via: `mcp:${clientId}`,
        detail: expect.objectContaining({ approval: waiting.itemId }),
      }),
    );
  } finally {
    await client.close();
    await closeFounder(t);
  }
}, 30_000);
