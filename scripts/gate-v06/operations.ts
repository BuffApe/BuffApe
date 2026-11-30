// The gate's operations steps: a backup with the real pg_dump (the Postgres image, in Docker) into
// a throwaway bucket prefix, its restore test, both in Status; maintenance mode (the `apps` switch)
// answering 503 in the member's language while the console works, then back; and a stopped worker
// shown as Down.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pgTools, postgresImage } from '../../packages/cli/src/commands/backup.ts';
import { runBackup } from '../../packages/modules/src/ops/backups.ts';
import { testBackup } from '../../packages/modules/src/ops/restore.ts';
import { createTestStorage } from '../../packages/storage/src/testing.ts';
import { check, type Result, result } from '../gate-v05/result.ts';
import { type Stack, until } from './stack.ts';

const PLAYGROUND = fileURLToPath(new URL('../../apps/playground', import.meta.url));

type Line = { kind?: string; name?: string; state: string; lastRunAt?: string | null };
const status = async (s: Stack) => (await s.owner('GET', '/v1/admin/ops/status')).json;

/** Whether Docker starts a container within a minute (a stuck Docker Desktop hangs `docker run`). */
function dockerRuns(): boolean {
  const ran = spawnSync('docker', ['run', '--rm', postgresImage(PLAYGROUND), 'true'], {
    timeout: 60_000,
    stdio: 'ignore',
  });
  return ran.status === 0;
}

/** 5. A backup and its restore test, run for real, show in Status. */
export async function backups(s: Stack): Promise<Result> {
  const r = result();
  if (!dockerRuns()) {
    check(r, false, "Docker didn't start a container within a minute: the backup can't run");
    return r;
  }
  const before = await status(s);
  r.measured.before = before?.backups?.map((b: Line) => `${b.kind} ${b.state}`);
  const bucket = await createTestStorage();
  try {
    const options = {
      key: randomBytes(32).toString('base64'),
      storage: bucket.storage,
      tools: pgTools(PLAYGROUND),
    };
    const done = await runBackup({ app: s.t.app }, options);
    r.measured.backup = { tables: done.tables, bytes: done.bytes };
    const tested = await testBackup({ app: s.t.app }, options);
    r.measured.restoreTest = { tables: tested.tables };
  } finally {
    await bucket.drop();
  }
  const after = await status(s);
  const lines: Line[] = after?.backups ?? [];
  r.measured.after = lines.map((b) => `${b.kind} ${b.state}`);
  for (const kind of ['backup', 'restore_test']) {
    const line = lines.find((b) => b.kind === kind);
    check(r, line?.state === 'healthy' && Boolean(line.lastRunAt), `Status shows the ${kind}`);
  }
  return r;
}

/** 6. With `apps` off, the app answers 503 with the notice; the console works; then it's back. */
export async function maintenance(s: Stack): Promise<Result> {
  const r = result();
  const backBy = new Date(Date.now() + 3_600_000).toISOString();
  const off = await s.owner('POST', `/v1/admin/ops/switches/apps/off?backBy=${backBy}`);
  check(r, off.status === 200, `switching apps off answered ${off.status}`);
  const refused = await until(
    () => s.member('GET', '/v1/notes', undefined, { 'accept-language': 'es' }),
    (res) => res.status === 503,
    15_000,
  );
  r.measured.app = {
    status: refused.status,
    code: refused.json?.code,
    message: refused.json?.message,
  };
  check(r, refused.json?.code === 'maintenance', 'the app answers 503 maintenance');
  const notice = await s.call('GET', '/v1/maintenance', {});
  check(
    r,
    notice.json?.maintenance === true && notice.json?.backBy === backBy,
    'the notice, back by',
  );
  const english = await s.call('GET', '/v1/notes', { 'accept-language': 'en' });
  r.measured.messages = { es: refused.json?.message, en: english.json?.message };
  check(r, english.json?.code === 'maintenance', 'a signed-out app is told too');
  check(r, refused.json?.message !== english.json?.message, 'the notice reads in each language');
  const admin = await s.owner('GET', '/v1/admin/inbox');
  check(r, admin.status === 200, 'the console keeps working');

  const on = await s.owner('POST', '/v1/admin/ops/switches/apps/on');
  check(r, on.status === 200, `switching apps on answered ${on.status}`);
  const back = await until(
    () => s.member('GET', '/v1/notes'),
    (res) => res.status === 200,
    15_000,
  );
  check(r, back.status === 200, 'the app is back');
  return r;
}

/** 9. The worker beats in Status; stopped, it shows as Down. */
export async function workerDown(s: Stack): Promise<Result> {
  const r = result();
  const worker = async () =>
    ((await status(s))?.processes ?? []).find((p: Line) => p.name === 'worker')?.state;
  r.measured.running = await worker();
  check(r, r.measured.running === 'healthy', 'a running worker is healthy');
  await s.heartbeat.stop();
  r.measured.stopped = await worker();
  check(r, r.measured.stopped === 'down', 'a stopped worker is Down');
  return r;
}
