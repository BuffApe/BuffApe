import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { createI18n } from '@buffcore/i18n';
import { postgres, redis, storage } from './probes.ts';
import { en } from './reachability.en.ts';
import es from './reachability.es.json' with { type: 'json' };

const messages = createI18n({ catalogs: [{ en, es }] });

const services = [
  { name: 'Postgres', setting: 'DATABASE_URL', probe: postgres },
  { name: 'Redis', setting: 'REDIS_URL', probe: redis },
  { name: 'RustFS', setting: 'APE_S3_ENDPOINT', probe: storage },
] as const;

/** The same example fallback the test kit uses when no service address is set. */
export function serviceEnvWithExample(root: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const file = join(root, '.env.example');
  const example = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const settings = { ...env };
  for (const { setting } of services) settings[setting] = env[setting] || example[setting];
  return settings;
}

async function reachable(
  probe: typeof postgres,
  value: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
      controller.abort();
    }, 2_000);
  });
  try {
    return await Promise.race([probe(value, controller.signal, env, cwd), deadline]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function firstUnavailable(env: NodeJS.ProcessEnv, cwd: string) {
  const answers = await Promise.all(
    services.map(({ setting, probe }) => {
      const value = env[setting];
      return value ? reachable(probe, value, env, cwd) : true;
    }),
  );
  return services[answers.indexOf(false)];
}

/** Ask each configured service for a reply and name the first to fail without revealing URLs. */
export async function unavailableService(
  env: NodeJS.ProcessEnv,
  cwd = process.cwd(),
  startupWaitMs = 0,
): Promise<string | undefined> {
  const until = performance.now() + startupWaitMs;
  let failed = await firstUnavailable(env, cwd);
  while (failed && performance.now() < until) {
    await delay(250);
    failed = await firstUnavailable(env, cwd);
  }
  if (!failed) return;
  const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
  const t = messages.forLocale(locale);
  return t('dev.services.unreachable', { service: failed.name });
}
