import { createHash } from 'node:crypto';
import {
  type ActionCall,
  type Actor,
  type App,
  defineModule,
  type OutgoingMail,
  runAction,
} from '@buffcore/server';
import { actAs, createTestApp, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { mcpRoutes } from '../connect/mcp.ts';
import { Event } from '../events/entities.ts';
import events from '../events/manifest.ts';
import { ruleStepPoint } from '../rules/step.ts';
import { AccountInvite } from './account-invite-entity.ts';
import { inviteMember, resendInvite } from './account-invites.ts';
import { closeAuth } from './auth.ts';
import { identityModule } from './manifest.ts';
import { inviteLink, type MembershipChange, onMembershipChanged } from './membership-points.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';

const page = 'https://app.example.test/invites?from=share';
const tokenOf = (link: string) => new URL(link).hash.slice(1);
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

function captureLogs({ log }: App) {
  const lines: string[] = [];
  const stream = Object.getOwnPropertySymbols(log).find((key) => key.description === 'pino.stream');
  if (!stream) throw new Error('Expected a Pino log stream');
  const logger = log as typeof log & Record<symbol, unknown>;
  const output = logger[stream];
  const level = logger.level;
  logger[stream] = { write: (line: string) => void lines.push(line) };
  logger.level = 'trace';
  return {
    lines,
    stop() {
      logger[stream] = output;
      logger.level = level;
    },
  };
}

describe('one-time invitation links', () => {
  let t: TestApp;
  let f: MemberFixture;
  let acceptPage: string | null;
  let pageCalls: unknown[][];
  let changes: MembershipChange[];
  let rules: ActionCall[];
  let delivery: OutgoingMail[];
  let reports: unknown[];
  let deliveryError: Error | undefined;
  let failDelivery: boolean;

  beforeAll(async () => {
    t = await createTestApp({
      product: { features: ['mcp-server'], connect: { allowOut: ['contact'] } },
      modules: [
        identityModule({ accountRoles }),
        audit,
        events,
        projects,
        defineModule({ key: 'connect', plugin: mcpRoutes, description: 'MCP test door' }),
        defineModule({
          key: 'rules',
          description: 'Observe what rules receive without changing the decision.',
          contributes: [
            ruleStepPoint.add(async (_ctx, call) => {
              rules.push(structuredClone(call));
              return null;
            }),
          ],
        }),
        defineModule({
          key: 'observer',
          description: 'Observe inputs to invitation hooks and mail delivery.',
          contributes: [
            inviteLink.add(async (...args: unknown[]) => {
              pageCalls.push(args);
              return acceptPage;
            }),
            onMembershipChanged.add(async (_ctx, change) => void changes.push(change)),
          ],
          hooks: {
            'server.sendMail': async (_app, mail) => {
              delivery.push(mail);
              if (failDelivery) {
                const token = mail.text.match(/\b[a-f0-9]{64}\b/)?.[0];
                deliveryError = new Error(`Failed sending ${mail.to} with ${page}#${token}`);
                throw deliveryError;
              }
              return null;
            },
            'server.onError': async (error) => void reports.push(error),
          },
        }),
      ],
    });
  });

  beforeEach(async () => {
    f = await memberFixture(t);
    acceptPage = `${page}#old-fragment`;
    pageCalls = [];
    changes = [];
    rules = [];
    delivery = [];
    reports = [];
    deliveryError = undefined;
    failDelivery = false;
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  const accept = async (token: string, id: string) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/account-invites/accept',
      payload: { token },
      headers: actAs(await f.actor(id)),
    });

  it('returns the configured URL once and only the matching email can use its token', async () => {
    const sent = await f.call('POST', '/invites', f.input({ link: true }));
    expect(sent.statusCode).toBe(200);
    const { id, link, emailSent } = sent.json();
    const token = tokenOf(link);
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(link).toBe(`${page}#${token}`);
    expect(emailSent).toBe(true);
    expect(f.token()).toBe(token);
    expect(sent.payload.split(link)).toHaveLength(2);
    expect(delivery).toHaveLength(1);
    expect(delivery[0]?.text).toContain(link);
    expect(delivery[0]?.html).toContain(link);
    expect(pageCalls.map((args) => args.length)).toEqual([1]);
    const row = await t.app.orm.em.fork().findOneOrFail(AccountInvite, { id });
    expect(row.inviteTokenHash).toBe(hash(token));
    expect(JSON.stringify(row)).not.toContain(token);
    const list = await f.call('GET', '/invites');
    expect(list.json().items[0]).toMatchObject({ id });
    expect(list.payload).not.toContain(token);
    expect(list.json().items[0]).not.toHaveProperty('link');
    expect((await accept(token, f.stranger)).statusCode).toBe(403);
    expect(await f.membership(f.stranger)).toBeNull();
    expect((await accept(token, f.guest)).json()).toEqual({ ok: true });
    expect((await accept(token, f.guest)).statusCode).toBe(409);
  });

  it.each(['invite', 'resend'])(
    'never replays or keeps a requested %s link in Redis',
    async (operation) => {
      const sent =
        operation === 'resend'
          ? await inviteMember(await f.ctx(), f.accountId, f.input())
          : undefined;
      const url = `/v1/accounts/${f.accountId}/invites${sent ? `/${sent.id}/resend` : ''}`;
      const key = `invitation-${f.accountId}`;
      const request = {
        method: 'POST' as const,
        url,
        payload: sent ? { link: true } : f.input({ link: true }),
        headers: { ...actAs(await f.actor()), 'idempotency-key': key },
      };
      const first = await t.server.inject(request);
      const second = await t.server.inject(request);
      expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
      expect(second.headers['idempotent-replay']).toBeUndefined();
      const firstLink = first.json().link;
      const secondLink = second.json().link;
      expect(firstLink).toBe(`${page}#${tokenOf(firstLink)}`);
      expect(secondLink).toBe(`${page}#${f.token()}`);
      expect(secondLink).not.toBe(firstLink);
      expect(delivery).toHaveLength(sent ? 3 : 2);
      expect(second.payload.split(secondLink)).toHaveLength(2);
      expect(delivery.at(-1)?.text).toContain(secondLink);
      expect(delivery.at(-1)?.html).toContain(secondLink);
      expect(await testRedisKeys(t.app.redis, `*idem:*${key}`)).toEqual([]);
      if (sent) {
        expect(first.json().id).toBe(sent.id);
        expect(second.json().id).toBe(sent.id);
        expect((await accept(tokenOf(firstLink), f.guest)).statusCode).toBe(409);
      }
    },
  );

  it('refuses operators, API keys, MCP and agents before making or rotating a token', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const actors: Actor[] = [
      await f.actor(f.owner, { kind: 'operator', roles: ['owner'] }),
      await f.actor(f.owner, { kind: 'client', via: 'api-key', roles: ['owner'] }),
      await f.actor(f.owner, { via: 'mcp' }),
      { kind: 'agent', id: 'test-agent' },
    ];
    const original = f.token();
    for (const actor of actors) {
      const ctx = t.app.ctx({ actor });
      const refused = { code: 'forbidden', messageKey: 'identity.errors.inviteLinkMember' };
      await expect(inviteMember(ctx, f.accountId, f.input({ link: true }))).rejects.toMatchObject(
        refused,
      );
      await expect(resendInvite(ctx, f.accountId, sent.id, { link: true })).rejects.toMatchObject(
        refused,
      );
      for (const [path, payload] of [
        ['', f.input({ link: true })],
        [`/${sent.id}/resend`, { link: true }],
      ] as const) {
        const answer = await t.server.inject({
          method: 'POST',
          url: `/v1/accounts/${f.accountId}/invites${path}`,
          headers: { ...actAs(actor), 'accept-language': 'es' },
          payload,
        });
        expect(answer.statusCode).toBe(403);
        expect(answer.json().code).toBe('forbidden');
        expect(answer.payload).not.toContain(original);
        expect(answer.json()).not.toHaveProperty('link');
        if (actor.kind === 'operator') {
          expect(answer.json()).toMatchObject({
            ...refused,
            message: 'Inicia sesión como miembro para solicitar un enlace de invitación.',
          });
        }
      }
    }
    const em = t.app.orm.em.fork();
    expect(await em.count(AccountInvite, { accountId: f.accountId })).toBe(1);
    expect(await em.findOneOrFail(AccountInvite, { id: sent.id })).toMatchObject({
      inviteTokenHash: hash(original),
    });
    expect(delivery).toHaveLength(1);
    expect(pageCalls).toHaveLength(1);
    expect(rules).toEqual([]);
  });

  it.each([
    ['job', { job: { name: 'test-job', key: 'test-job-key' } }],
    ['flow', { flow: { flowId: 'flow', runId: 'run', activationId: 'activation', name: 'test' } }],
  ])('refuses a response link from a %s running as a member', async (_caller, source) => {
    const ctx = { ...(await f.ctx()), ...source };
    const sent = await inviteMember(ctx, f.accountId, f.input());
    const original = f.token();
    const refused = { code: 'forbidden', messageKey: 'identity.errors.inviteLinkMember' };
    await expect(inviteMember(ctx, f.accountId, f.input({ link: true }))).rejects.toMatchObject(
      refused,
    );
    await expect(resendInvite(ctx, f.accountId, sent.id, { link: true })).rejects.toMatchObject(
      refused,
    );
    expect(delivery).toHaveLength(1);
    expect(f.token()).toBe(original);
  });

  it('limits resends by client address before another invitation email is sent', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const headers = actAs(await f.actor());
    const resend = (ip: string) =>
      t.server.inject({
        method: 'POST',
        url: `/v1/accounts/${f.accountId}/invites/${sent.id}/resend`,
        remoteAddress: '127.0.0.1',
        headers: { ...headers, 'x-forwarded-for': ip },
      });
    for (let n = 0; n < 10; n++) {
      expect((await resend('198.51.100.20')).statusCode).toBe(200);
    }
    const refused = await resend('198.51.100.20');
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: 'rate_limited' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(600);
    expect(delivery).toHaveLength(11);
    expect((await resend('198.51.100.21')).statusCode).toBe(200);
    expect(delivery).toHaveLength(12);
  });

  it('keeps invitation writes out of MCP and returns no link or token on refusal', async () => {
    const linked = await inviteMember(await f.ctx(), f.accountId, f.input({ link: true }));
    const actor = await f.actor(f.owner, { via: 'mcp' });
    const mcp = (method: string, params?: object) =>
      t.server.inject({
        method: 'POST',
        url: '/mcp',
        headers: { ...actAs(actor), accept: 'application/json, text/event-stream' },
        payload: { jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) },
      });
    const list = await mcp('tools/list');
    expect(list.statusCode).toBe(200);
    expect(list.json().result.tools.map((tool: { name: string }) => tool.name)).toContain(
      'projects_go_live',
    );
    for (const name of [
      'identity_invite_member',
      'identity_resend_invite',
      'identity_change_invite',
    ]) {
      expect(list.payload).not.toContain(name);
      const response = await mcp('tools/call', {
        name,
        arguments: {
          params: { accountId: f.accountId, inviteId: linked.id },
          body: f.input({ link: true }),
        },
      });
      expect(response.json().error).toMatchObject({
        code: -32602,
        message: expect.stringContaining(`Unknown tool: ${name}`),
      });
      expect(response.payload).not.toContain(tokenOf(linked.link ?? ''));
    }
    expect(delivery).toHaveLength(1);
  });

  it('keeps links and tokens out of audit, membership hooks, events, rule inputs and failure reports', async () => {
    failDelivery = true;
    const log = captureLogs(t.app);
    try {
      const result = await f.call('POST', '/invites', f.input({ link: true }));
      const { id, link, emailSent } = result.json();
      expect(result.statusCode).toBe(200);
      expect(emailSent).toBe(false);
      const response = await runAction(await f.ctx(), 'identity.resend_invite', {
        params: { accountId: f.accountId, inviteId: id },
        body: { link: true },
      });
      expect(response).toMatchObject({ id, emailSent: false });
      const lastLink = (response as { link: string }).link;
      expect(String(deliveryError)).toContain(lastLink);
      expect(delivery).toHaveLength(2);
      const em = t.app.orm.em.fork();
      const rows = await em.find(AuditLog, { objectId: f.accountId });
      expect(rows.map(({ action, detail }) => ({ action, detail }))).toEqual([
        { action: 'identity.invite_member', detail: { inviteId: id } },
        { action: 'identity.resend_invite', detail: { inviteId: id } },
      ]);
      expect(changes.map((change) => change.step)).toEqual(['invite_member', 'resend_invite']);
      expect(rules.map((rule) => rule.action)).toEqual([
        'identity.invite_member',
        'identity.resend_invite',
      ]);
      expect(rules[1]?.input.body).toEqual({ link: true });
      expect(reports.map(String)).toEqual([
        'Error: Invitation email delivery failed',
        'Error: Invitation email delivery failed',
      ]);
      expect(log.lines.filter((line) => line.includes('email failed'))).toHaveLength(2);
      expect(log.lines.some((line) => line.includes(`/v1/accounts/${f.accountId}/invites`))).toBe(
        true,
      );
      const emitted = await em.find(Event, {});
      expect(emitted).toEqual([]);
      const observed = JSON.stringify([
        rows,
        changes,
        rules,
        emitted,
        reports.map(String),
        log.lines,
      ]);
      for (const url of [link, lastLink]) {
        expect(observed).not.toContain(url);
        expect(observed).not.toContain(tokenOf(url));
        expect(observed).not.toContain(hash(tokenOf(url)));
      }
    } finally {
      log.stop();
    }
  });

  it('refuses a link before writing or mailing when no accept page is configured', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const original = f.token();
    acceptPage = null;
    const expected = {
      messageKey: 'identity.errors.inviteLinkUnavailable',
      code: 'invite_link_unavailable',
    };
    for (const [path, body] of [
      ['/invites', f.input({ link: true })],
      [`/invites/${sent.id}/resend`, { link: true }],
    ] as const) {
      const answer = await f.call('POST', path, body);
      expect(answer.statusCode).toBe(409);
      expect(answer.json()).toMatchObject(expected);
    }
    expect(delivery).toHaveLength(1);
    expect(await t.app.orm.em.fork().count(AccountInvite, { accountId: f.accountId })).toBe(1);
    expect((await accept(original, f.guest)).statusCode).toBe(200);
  });
});
