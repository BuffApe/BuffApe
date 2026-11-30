import type { ChildProcess } from 'node:child_process';
import { createI18n } from '@buffcore/i18n';
import type { DevEnv, DevProcess } from './dev.ts';

const words = createI18n({
  catalogs: [{ en: { 'dev.ready': 'Ready: {url}' }, es: { 'dev.ready': 'Listo: {url}' } }],
});
const t = (url: string) =>
  words.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    'dev.ready',
    { url },
  );

async function answers(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(1500) })).status < 500;
  } catch {
    return false;
  }
}

/** Compose has waited for its services; wait for the Node children and their served URLs. */
export function watchDevReady(
  entries: DevProcess[],
  children: ChildProcess[],
  env: DevEnv,
): () => void {
  const started = new Set<ChildProcess>();
  const urls = entries.flatMap(({ name }) => {
    const url = { api: env.APE_API_URL, admin: env.APE_ADMIN_URL, app: env.APE_APP_URL }[name];
    return url ? [url] : [];
  });
  let stopped = false;
  let polling = false;
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  const check = async () => {
    if (stopped || polling || started.size !== children.length) return;
    polling = true;
    const up = await Promise.all(urls.map(answers));
    polling = false;
    if (!stopped && up.every(Boolean)) {
      stop();
      console.log(
        t(entries.some(({ name }) => name === 'admin') ? env.APE_ADMIN_URL : env.APE_API_URL),
      );
    }
  };
  const timer = setInterval(() => void check(), 250);
  timer.unref();
  for (const child of children) {
    child.once('spawn', () => started.add(child));
    child.once('error', stop);
    child.once('exit', stop);
    child.once('close', stop);
  }
  return stop;
}
