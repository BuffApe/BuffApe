import type { ChildProcess } from 'node:child_process';
import { createI18n } from '@buffcore/i18n';
import { appRanCue } from './community-cue.ts';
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

/**
 * Only the status counts; the body is cancelled at once. An unread body larger than the stream's
 * buffer (a site's HTML 404 at `/`, say) pauses Node's HTTP parser, and the server closing that
 * socket then fails an internal assertion and ends this process.
 */
async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    await response.body?.cancel().catch(() => {});
    return response.status < 500;
  } catch {
    return false;
  }
}

/**
 * Compose has waited for its services; wait for the Node children and their served URLs. The
 * line names `console`, the console's address as people open it (`/app` with a package at the
 * product's root), when given. Then the community cue, when due (`community-cue.ts`).
 */
export function watchDevReady(
  entries: DevProcess[],
  children: ChildProcess[],
  env: DevEnv,
  console_ = env.APE_ADMIN_URL,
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
      console.log(t(entries.some(({ name }) => name === 'admin') ? console_ : env.APE_API_URL));
      // Once per run, after the app answers: the community cue, until its questions are answered.
      const cue = appRanCue();
      if (cue) console.log(cue);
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
