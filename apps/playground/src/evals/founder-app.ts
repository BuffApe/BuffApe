import type { AssistantAsk } from '@buffcore/contracts/automation';
import { runSeeds } from '@buffcore/db';
import { closeAuth, MINIMAL, User } from '@buffcore/modules/identity';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import product from '../../buffcore.config.ts';
import { playgroundModules } from '../app.ts';
import { exampleI18n } from '../modules/intake/example.ts';

export const owner = { kind: 'operator' as const, id: MINIMAL.owner.id, roles: ['owner'] };
export const ownerHeaders = actAs(owner);

/** Isolated synthetic app, with fixture AI unless a person explicitly opts into the live eval. */
export async function founderApp(mode: 'fixture' | 'live' = 'fixture') {
  if (mode === 'live' && process.env.APE_ALLOW_LIVE_AI !== '1') {
    throw new Error(exampleI18n.t('en', 'intake.eval.liveRequired'));
  }
  const liveEnv =
    mode === 'live'
      ? {
          APE_AI_MODE: 'live',
          APE_ALLOW_LIVE_AI: '1',
          ...(process.env.ANTHROPIC_API_KEY
            ? { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY }
            : {}),
        }
      : {};
  const t = await createTestApp({
    modules: playgroundModules(product),
    product,
    env: { APE_API_URL: 'http://127.0.0.1:8606', APE_API_PORT: '8606', ...liveEnv },
  });
  try {
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await t.app.orm.em.fork().nativeUpdate(User, { id: owner.id }, { twoFactorEnabled: true });
    return t;
  } catch (error) {
    await closeFounder(t);
    throw error;
  }
}

export async function closeFounder(t: TestApp) {
  await closeAuth(t.app);
  await t.close();
}

export async function askFounder(t: TestApp, headers = ownerHeaders): Promise<AssistantAsk> {
  const created = await t.server.inject({
    method: 'POST',
    url: '/v1/admin/assistant/asks',
    headers,
    payload: { question: t.app.i18n.t('en', 'intake.example.question') },
  });
  if (created.statusCode !== 200) throw new Error('assistant.ask failed');
  await drainJobs(t.app, { timeoutMs: 180_000 });
  return readAsk(t, created.json<AssistantAsk>().id, headers);
}

export async function readAsk(
  t: TestApp,
  id: string,
  headers = ownerHeaders,
): Promise<AssistantAsk> {
  const response = await t.server.inject({ url: `/v1/admin/assistant/asks/${id}`, headers });
  if (response.statusCode !== 200) throw new Error('assistant.get_ask failed');
  return response.json<AssistantAsk>();
}

export async function planAction(t: TestApp, id: string, action: string) {
  return t.server.inject({
    method: 'POST',
    url: `/v1/admin/assistant/asks/${id}/${action}`,
    headers: ownerHeaders,
  });
}
