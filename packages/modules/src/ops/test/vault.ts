import { defineProduct } from '@buffcore/config';
import { defineEmail } from '@buffcore/emails';
import { defineModule, fakeHttp, type ResolveSecret } from '@buffcore/server';
import { actAs } from '@buffcore/server/testing';
import { vi } from 'vitest';
import { buffcoreModules } from '../../index.ts';
import { notificationKinds } from '../../notifications/kinds.ts';
import { RESEND_URL } from '../../notifications/providers/resend.ts';
import { createProductTestApp, MINIMAL, owner } from '../../testing.ts';

export const SENTINEL = 'arbitraryMarigoldValueNobodyRedacts';
export const REF = { ref: 'mail/opaque-reference' };
export const mail = {
  to: 'member@example.test',
  subject: 'Test',
  html: '<p>Test</p>',
  text: 'Test',
  template: 'test.vault',
};
const email = defineEmail<Record<string, never>>({
  key: 'test.vault',
  subject: () => 'Test',
  Body: () => 'Test',
});
const kinds = defineModule({
  key: 'vault-test',
  description: 'Hermetic service reference tests.',
  contributes: [
    notificationKinds.add({ 'test.vault': { to: ['member'], channels: ['email'], email } }),
  ],
});
const product = defineProduct({
  name: 'test',
  buffcore: '0.8.9',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

export async function vaultApp() {
  let reply = { status: 200, body: { id: 'sent' } as unknown };
  const http = fakeHttp({ [`POST ${RESEND_URL}`]: () => reply });
  const t = await createProductTestApp(
    { product, modules: [...buffcoreModules(product), kinds] },
    { http },
  );
  const resolver = vi.fn<ResolveSecret>(async () => SENTINEL);
  t.app.resolveSecret = resolver;
  const logs = captureLogs(t);
  const admin = (
    method: 'PATCH' | 'POST' | 'GET',
    path: string,
    fields?: Record<string, unknown>,
    headers = actAs(owner),
  ) =>
    t.server.inject({
      method,
      url: `/v1/admin/services${path}`,
      headers,
      ...(fields ? { body: { fields } } : {}),
    });
  const ctx = () => t.app.ctx({ actor: owner });
  return {
    t,
    http,
    resolver,
    logs,
    admin,
    ctx,
    reply: (status: number, body: unknown) => {
      reply = { status, body };
    },
  };
}

export function captureLogs(t: Awaited<ReturnType<typeof createProductTestApp>>): string[] {
  const logs: string[] = [];
  t.app.log.level = 'trace';
  const symbol = Object.getOwnPropertySymbols(t.app.log).find(
    (s) => s.description === 'pino.stream',
  );
  if (!symbol) throw new Error('The test logger has no output stream');
  const stream = (t.app.log as unknown as Record<symbol, { write(line: string): boolean }>)[symbol];
  if (!stream) throw new Error('The test logger has no output stream');
  vi.spyOn(stream, 'write').mockImplementation((line) => {
    logs.push(line);
    return true;
  });
  return logs;
}

/** Raw SQL for every application table, including rows normally hidden by the API. */
export async function rawDatabase(t: Awaited<ReturnType<typeof vaultApp>>['t']): Promise<string> {
  const em = t.app.orm.em.fork();
  const tables = await em.execute<{ schema: string; name: string }[]>(
    "select schemaname as schema, tablename as name from pg_catalog.pg_tables where schemaname not in ('pg_catalog', 'information_schema')",
  );
  const rows = [];
  for (const table of tables) {
    const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
    rows.push(await em.execute(`select * from ${quote(table.schema)}.${quote(table.name)}`));
  }
  return JSON.stringify(rows);
}

export { MINIMAL };
