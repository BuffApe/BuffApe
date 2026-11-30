import { runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { passkeyFlows } from '../identity/test/passkey-flows.ts';
import { connectModule } from './manifest.ts';
import { oauthFlow } from './test/oauth-flow.ts';

describe('OAuth for MCP clients, with passkeys required', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identityModule(), audit, connectModule()],
      product: { features: ['mcp-server'], signIn: { operators: { passkeys: 'require' } } },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('refuses a sign-in still waiting for a passkey, and allows it once one is added', async () => {
    const flow = oauthFlow(t);
    const passkeys = passkeyFlows(() => t);
    const { email, password } = MINIMAL.owner;
    // Two sign-ins with password and authenticator, both waiting for a passkey.
    const { cookies: waiting, totpUri } = await flow.owner();
    const other = await flow.signIn(email, password, totpUri);
    expect((await passkeys.addPasskey(other, 'Laptop')).res.statusCode).toBe(200);
    const client = await flow.register(other);

    const refused = await flow.connect(waiting, client);
    expect(refused.refused?.statusCode).toBe(403);
    expect(refused.refused?.json().code).toBe('NOT_AN_OPERATOR');

    expect((await passkeys.addPasskey(waiting, 'Phone')).res.statusCode).toBe(200);
    expect((await flow.connect(waiting, client)).tokens?.access_token).toBeTruthy();
  });
});
