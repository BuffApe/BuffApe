// Test-only: a product with the host's path on `smtp`, the host's key, a fake vault, and helpers
// to call as the host, the Owner and others. Made-up keys, IDs and values only.
import { createHash } from 'node:crypto';
import { defineProduct, type HostSettingsConfig } from '@buffcore/config';
import { HOST_KEY_HEADER } from '@buffcore/contracts/services';
import { type Actor, BUFFCORE_VERSION, type ResolveSecret } from '@buffcore/server';
import { actAs } from '@buffcore/server/testing';
import { vi } from 'vitest';
import { Operator, User } from '../../identity/entities.ts';
import { buffcoreModules } from '../../index.ts';
import { captureLogs } from '../../ops/test/vault.ts';
import { createProductTestApp, owner } from '../../testing.ts';

export const HOST_KEY = 'made-up-host-key-0123456789abcdef0123456789';
export const HASH = createHash('sha256').update(HOST_KEY).digest('hex');
export const REF = { ref: 'host/smtp-password-opaque' };
export const SENTINEL = 'arbitraryHeliotropeValueNobodyRedacts';
export const OLD_SECRET = 'made-up-literal-password-quince';
export const SMTP: HostSettingsConfig = {
  service: 'smtp',
  fields: ['host', 'port', 'security', 'user', 'password'],
};
export const supporter: Actor = {
  kind: 'operator',
  id: '01928c6e-0000-7000-8000-0000000000a1',
  roles: ['support'],
};

const ai = { classes: { internal: { providers: ['anthropic' as const] } }, profiles: {} };
const automation = { classes: { 'ops.weekly_summary': 'internal' } };

export function hostProduct(hostSettings?: HostSettingsConfig) {
  return defineProduct({
    name: 'test',
    buffcore: BUFFCORE_VERSION,
    platforms: ['web'],
    locales: ['en', 'es'],
    features: ['ai', 'automation', 'api-keys', 'machine-keys'],
    ...(hostSettings ? { hostSettings } : {}),
  });
}

export async function hostApp(hostSettings: HostSettingsConfig | null = SMTP) {
  const product = hostProduct(hostSettings ?? undefined);
  const t = await createProductTestApp(
    { product, modules: buffcoreModules(product, { ai, automation } as never) },
    { env: { APE_HOST_KEY_SHA256: HASH } },
  );
  const resolver = vi.fn<ResolveSecret>(async () => SENTINEL);
  t.app.resolveSecret = resolver;
  const em = t.app.orm.em.fork();
  em.create(User, {
    id: supporter.id,
    name: 'Sam Support',
    email: 'support@example.test',
    emailVerified: true,
  });
  em.create(Operator, { userId: supporter.id, roles: ['support'] });
  await em.flush();
  const logs = captureLogs(t);
  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    url: string,
    headers: Record<string, string>,
    payload?: object,
  ) => t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const host = { [HOST_KEY_HEADER]: HOST_KEY };
  return {
    t,
    resolver,
    logs,
    host,
    read: (headers: Record<string, string> = host) => call('GET', '/v1/host/settings', headers),
    propose: (fields: object, headers: Record<string, string> = host) =>
      call('POST', '/v1/host/settings', headers, { fields }),
    admin: (method: 'GET' | 'PATCH', path: string, fields?: object, headers = actAs(owner)) =>
      call(method, `/v1/admin/services${path}`, headers, fields ? { fields } : undefined),
    approve: (itemId: string, headers = actAs(owner)) =>
      call('POST', `/v1/admin/approvals/${itemId}/approve`, headers, {}),
    draft: (itemId: string) => call('GET', `/v1/admin/automation/drafts/${itemId}`, actAs(owner)),
    setRules: (rules: object[] | null) =>
      call('PUT', '/v1/admin/rules/host.propose_settings', actAs(owner), { rules }),
    audit: () =>
      t.app.orm.em
        .fork()
        .execute<{ action: string; actor_kind: string; result: string; detail: unknown }[]>(
          "select action, actor_kind, result, detail from audit_log where action like 'host.%' or action like 'automation.%' or action like 'rules.%' order by at, id",
        ),
  };
}
