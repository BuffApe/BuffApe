// The agent over HTTP, on fake build tools: the token, the queue, the engines' steps, the log's
// redaction, a failure carried back, files, cancel, restarts and the 7-day sweep.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JobView } from './client.ts';
import { encodeParams, HEADER, type JobInput, LIMITS } from './params.ts';
import { authorized, machineHealth } from './server.ts';
import { type Fake, fakeTools, startAgent, TOKEN, until } from './test/fake.ts';

let fake: Fake;
let agent: Awaited<ReturnType<typeof startAgent>>;

const call = (path: string, init: RequestInit = {}, token = TOKEN) =>
  fetch(`${agent.url}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...init.headers },
  });
const submit = async (params: JobInput) => {
  const headers = { [HEADER]: encodeParams(params) };
  const res = await call('/v1/jobs', { method: 'POST', headers, body: 'tar bytes' });
  return { status: res.status, job: (await res.json()) as JobView & { error?: string } };
};
const jobOf = async (id: string) => (await (await call(`/v1/jobs/${id}`)).json()) as JobView;
const ended = (id: string) =>
  until(async () => ['succeeded', 'failed', 'canceled'].includes((await jobOf(id)).state));
const logOf = async (id: string, offset = 0) =>
  (await call(`/v1/jobs/${id}/log?offset=${offset}`)).text();

beforeEach(async () => {
  fake = fakeTools();
  agent = await startAgent(fake);
});
afterEach(() => new Promise((resolve) => agent.server.close(resolve)));

describe('the token', () => {
  it('refuses every route without it, or with another (401)', async () => {
    for (const path of ['/v1/health', '/v1/jobs', '/v1/jobs/x/log']) {
      const none = await fetch(`${agent.url}${path}`);
      expect(none.status).toBe(401);
      expect(none.headers.get('www-authenticate')).toBe('Bearer');
      expect((await call(path, {}, 'another-token-of-at-least-32-chars')).status).toBe(401);
    }
    expect(fake.calls).toEqual([]);
  });

  it('compares in constant time, whatever the lengths', () => {
    expect(authorized(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(authorized(`Bearer ${TOKEN}x`, TOKEN)).toBe(false);
    expect(authorized(TOKEN, TOKEN)).toBe(false);
    expect(authorized(undefined, TOKEN)).toBe(false);
  });
});

describe('a simulator build', () => {
  it('runs each step as an argument array, and its files come with a sidecar', async () => {
    fake.tree['apps/app/package.json'] = '{}';
    const { status, job } = await submit({
      engine: 'simulator',
      app: 'apps/app',
      env: { EXPO_PUBLIC_API_URL: 'http://api.test' },
      secrets: { SENTRY_TOKEN: 'sentry-secret-value' },
      buildNumber: '42',
      commit: 'abc1234',
    });
    expect(status).toBe(201);
    expect(job).toMatchObject({ state: 'running', position: 0, secrets: ['SENTRY_TOKEN'] });
    expect(JSON.stringify(job)).not.toContain('sentry-secret-value');
    await ended(job.id);
    const done = await jobOf(job.id);
    expect(done).toMatchObject({
      state: 'succeeded',
      files: ['App.app.zip', 'build.json'],
      position: null,
    });

    expect(fake.programs()).toEqual([
      'tar',
      'pnpm',
      'expo',
      'pod',
      '/usr/libexec/PlistBuddy',
      'xcodebuild',
      'ditto',
      'plutil',
      'plutil',
    ]);
    const [, install, prebuild, pods, plist, xcode] = fake.calls;
    expect(install?.argv).toEqual(['pnpm', 'install', '--frozen-lockfile']);
    expect(prebuild?.argv).toEqual(['expo', 'prebuild', '--platform', 'ios', '--no-install']);
    expect(prebuild?.cwd).toMatch(/src[\\/]apps[\\/]app$/);
    expect(pods?.argv).toEqual(['pod', 'install', '--repo-update']);
    expect(plist?.argv.slice(1, 3)).toEqual(['-c', 'Set :CFBundleVersion 42']);
    expect(xcode?.argv).toContain('generic/platform=iOS Simulator');
    expect(xcode?.argv).toContain('CODE_SIGNING_ALLOWED=NO');
    expect(xcode?.env).toMatchObject({
      CI: '1',
      EXPO_PUBLIC_API_URL: 'http://api.test',
      SENTRY_TOKEN: 'sentry-secret-value',
      BUILD_NUMBER: '42',
      COREPACK_DEFAULT_TO_LATEST: '0',
    });
    const derived = xcode?.argv[xcode.argv.indexOf('-derivedDataPath') + 1];
    expect(derived).toBe(join(agent.store.folder(job.id), 'work', 'derived'));
    expect(xcode?.env.PATH?.split(delimiter)[0]).toMatch(
      /apps[\\/]app[\\/]node_modules[\\/]\.bin$/,
    );

    const zip = await call(`/v1/jobs/${job.id}/files/App.app.zip`);
    expect(await zip.text()).toBe('zip');
    const sidecar = await (await call(`/v1/jobs/${job.id}/files/build.json`)).json();
    expect(sidecar).toEqual({
      file: 'App.app.zip',
      version: '1.2.3',
      buildNumber: '42',
      engine: 'simulator',
      commit: 'abc1234',
    });
    // Ended: the workspace, the archive and the secrets are gone; the record, log and files stay.
    const folder = agent.store.folder(job.id);
    for (const gone of ['secrets.json', 'source.tar', 'work'])
      expect(existsSync(join(folder, gone)), gone).toBe(false);
    for (const kept of ['job.json', 'log.txt', 'files/App.app.zip'])
      expect(existsSync(join(folder, kept)), kept).toBe(true);
  });

  it('keeps an ios/ folder the app brings, and needs a lockfile and the app', async () => {
    fake.tree['ios/App.xcworkspace/x'] = '';
    const own = await submit({ engine: 'simulator' });
    await ended(own.job.id);
    expect(fake.programs()).not.toContain('expo');
    expect(fake.programs()).not.toContain('/usr/libexec/PlistBuddy');

    delete fake.tree['pnpm-lock.yaml'];
    fake.tree['yarn.lock'] = '';
    await ended((await submit({ engine: 'simulator' })).job.id);
    expect(fake.calls.find((c) => c.argv[0] === 'yarn')?.argv).toEqual([
      'yarn',
      'install',
      '--frozen-lockfile',
    ]);

    delete fake.tree['yarn.lock'];
    const none = await submit({ engine: 'simulator' });
    await ended(none.job.id);
    expect(await jobOf(none.job.id)).toMatchObject({
      state: 'failed',
      exitCode: null,
      summary: /No lockfile/,
    });

    const missing = await submit({ engine: 'simulator', app: 'apps/none' });
    await ended(missing.job.id);
    expect((await jobOf(missing.job.id)).summary).toMatch(/no app at apps\/none/);
  });
});

describe('an eas-local build', () => {
  it('runs eas build --local with the profile, and names the IPA after the app', async () => {
    const { job } = await submit({ engine: 'eas-local', profile: 'preview' });
    await ended(job.id);
    expect(await jobOf(job.id)).toMatchObject({
      state: 'succeeded',
      files: ['App.ipa', 'build.json'],
    });
    const eas = fake.calls.find((c) => c.argv[0] === 'eas');
    expect(eas?.argv.slice(0, 6)).toEqual([
      'eas',
      'build',
      '--platform',
      'ios',
      '--local',
      '--non-interactive',
    ]);
    expect(eas?.argv.slice(-2)).toEqual(['--profile', 'preview']);
    expect(eas?.env).toMatchObject({
      EAS_NO_VCS: '1',
      EAS_PROJECT_ROOT: join(agent.store.folder(job.id), 'work', 'src'),
      EAS_LOCAL_BUILD_WORKINGDIR: join(agent.store.folder(job.id), 'work', 'eas'),
    });
    expect(existsSync(join(agent.store.folder(job.id), 'work'))).toBe(false);
    expect(await (await call(`/v1/jobs/${job.id}/files/App.ipa`)).text()).toBe('ipa');
  });
});

describe('the queue', () => {
  it('runs one job at a time in order, the next waiting with its place in line', async () => {
    const release = fake.hold('pnpm');
    const first = (await submit({ engine: 'simulator' })).job;
    const second = (await submit({ engine: 'simulator' })).job;
    const third = (await submit({ engine: 'simulator' })).job;
    await until(async () => (await jobOf(first.id)).state === 'running');
    expect((await jobOf(first.id)).position).toBe(0);
    expect((await jobOf(second.id)).position).toBe(1);
    expect((await jobOf(third.id)).position).toBe(2);
    const health = await (await call('/v1/health')).json();
    expect(health).toEqual({
      ok: true,
      xcode: 'Xcode 26.5',
      freeGb: 120,
      queue: { running: first.id, queued: 2 },
    });
    const waiting = await call(`/v1/jobs/${second.id}/log`);
    expect(waiting.headers.get('x-job-state')).toBe('queued');
    expect(waiting.headers.get('x-job-position')).toBe('1');
    expect(fake.programs().filter((p) => p === 'tar')).toHaveLength(1);

    release();
    await ended(third.id);
    const [a, b, c] = await Promise.all([first, second, third].map((j) => jobOf(j.id)));
    expect(Date.parse(b?.startedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(a?.finishedAt ?? ''));
    expect(Date.parse(c?.startedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(b?.finishedAt ?? ''));
    expect(await logOf(second.id)).toContain(`Job ${second.id}: simulator`);
  });

  it('cancels a waiting job and a running one, and not one that ended', async () => {
    const release = fake.hold('pnpm');
    const running = (await submit({ engine: 'simulator' })).job;
    const waiting = (await submit({ engine: 'simulator' })).job;
    await until(async () => (await jobOf(running.id)).state === 'running');
    const cancel = (id: string) => call(`/v1/jobs/${id}/cancel`, { method: 'POST' });
    expect(await (await cancel(waiting.id)).json()).toMatchObject({
      state: 'canceled',
      position: null,
    });
    expect(await (await cancel(running.id)).json()).toMatchObject({
      state: 'canceled',
      summary: 'Canceled.',
    });
    expect((await cancel(running.id)).status).toBe(409);
    release();
    expect(await logOf(running.id)).toContain('Canceled.');
    expect(existsSync(join(agent.store.folder(running.id), 'work'))).toBe(false);
  });

  it('stops a build that runs out of time', async () => {
    await new Promise((resolve) => agent.server.close(resolve));
    agent = await startAgent(fake, { limitMinutes: 0.001 });
    fake.hold('pnpm');
    const { job } = await submit({ engine: 'simulator' });
    await ended(job.id);
    expect(await jobOf(job.id)).toMatchObject({
      state: 'failed',
      exitCode: null,
      summary: 'It ran out of time.',
    });
  });
});

describe('a failed build', () => {
  it('comes back with its exit code, its error lines and a sentence, the secrets redacted', async () => {
    fake.fails.xcodebuild = {
      code: 65,
      said: 'Compiling\nerror: SyntaxError in App.tsx, token sk-secret-1\nanother line\n** BUILD FAILED **\n',
    };
    const { job } = await submit({ engine: 'simulator', secrets: { KEY: 'sk-secret-1' } });
    await ended(job.id);
    const failed = await jobOf(job.id);
    expect(failed).toMatchObject({
      state: 'failed',
      exitCode: 65,
      summary: 'xcodebuild failed with exit code 65.',
    });
    expect(failed.errorLines).toEqual([
      'error: SyntaxError in App.tsx, token [secret]',
      '** BUILD FAILED **',
      'xcodebuild failed with exit code 65.',
    ]);
    const log = await logOf(job.id);
    expect(log).not.toContain('sk-secret-1');
    expect(log).toContain('another line');
    expect(await logOf(job.id, log.length - 10)).toBe(log.slice(-10));
    expect((await call(`/v1/jobs/${job.id}/files/build.json`)).status).toBe(404);
  });

  it('says what a failed read of the version printed', async () => {
    fake.fails.plutil = { code: 1, said: 'No value at that key path' };
    const { job } = await submit({ engine: 'simulator' });
    await ended(job.id);
    expect(await logOf(job.id)).toContain('No value at that key path');
  });
});

describe('refused requests', () => {
  it('turns down bad parameters (400), too large (413), and unknown jobs and routes (404)', async () => {
    const bad = await submit({ engine: 'simulator', app: '../outside' });
    expect(bad).toMatchObject({ status: 400, job: { error: /folder inside the archive/ } });
    const none = await call('/v1/jobs', { method: 'POST', body: 'x' });
    expect(none.status).toBe(400);
    const params = await submit({ engine: 'simulator', env: { BIG: 'x'.repeat(20_000) } });
    expect(params).toMatchObject({ status: 413, job: { error: /parameters pass/ } });
    const archive = LIMITS.archive;
    LIMITS.archive = 4;
    try {
      expect((await submit({ engine: 'simulator' })).status).toBe(413);
      const streamed = await call('/v1/jobs', {
        method: 'POST',
        headers: { [HEADER]: encodeParams({ engine: 'simulator' }) },
        body: new Blob(['tar bytes']).stream(),
        duplex: 'half',
      } as RequestInit);
      expect(await streamed.json()).toEqual({ error: 'The archive passes 4 bytes.' });
    } finally {
      LIMITS.archive = archive;
    }
    expect(agent.store.jobs.size).toBe(0);
    expect((await call('/v1/jobs/nope')).status).toBe(404);
    expect((await call('/v1/elsewhere')).status).toBe(404);
    const { job } = await submit({ engine: 'simulator' });
    await ended(job.id);
    expect((await call(`/v1/jobs/${job.id}/log?offset=-1`)).status).toBe(400);
    expect((await call(`/v1/jobs/${job.id}/files/..%2Fjob.json`)).status).toBe(404);
    expect((await call(`/v1/jobs/${job.id}/other`)).status).toBe(404);
    expect(fake.programs().filter((p) => p === 'tar')).toHaveLength(1);
  });

  it('reads Xcode and the free disk, healthy only with Xcode answering', async () => {
    const health = await machineHealth(agent.dir);
    expect(health.freeGb).toBeGreaterThan(0);
    expect(health.ok).toBe(health.xcode !== null && health.freeGb >= 10);
  });

  it('answers 503 when the Mac isn’t healthy', async () => {
    await new Promise((resolve) => agent.server.close(resolve));
    agent = await startAgent(fake, { health: async () => ({ ok: false, xcode: null, freeGb: 3 }) });
    const res = await call('/v1/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, xcode: null });
  });
});

describe('across restarts', () => {
  it('stops its build when the agent stops, and leaves the waiting jobs queued', async () => {
    fake.hold('pnpm');
    const running = (await submit({ engine: 'simulator' })).job;
    const waiting = (await submit({ engine: 'simulator' })).job;
    await until(async () => (await jobOf(running.id)).state === 'running');
    await agent.queue.stop();
    expect(await jobOf(running.id)).toMatchObject({
      state: 'failed',
      summary: 'The agent stopped during the build.',
    });
    expect(await jobOf(waiting.id)).toMatchObject({ state: 'queued', position: 1 });
    agent.queue.kick();
    expect(agent.queue.running).toBe(null);
  });

  it('keeps the queue, fails the job that was running, and sweeps jobs after 7 days', async () => {
    fake.hold('pnpm');
    const running = (await submit({ engine: 'simulator' })).job;
    const waiting = (await submit({ engine: 'simulator' })).job;
    await until(async () => (await jobOf(running.id)).state === 'running');
    // The agent stops with a job running (held for good here): the next one finds it on disk.
    const folder = agent.store.folder(running.id);
    // The file is written just after the state changes: wait for it, as a slow runner may lag.
    const onDisk = () => JSON.parse(readFileSync(join(folder, 'job.json'), 'utf8')).state;
    await until(() => onDisk() === 'running');
    expect(onDisk()).toBe('running');
    const later = fakeTools();
    const restarted = await startAgent(later, { dir: agent.dir });
    const was = restarted.store.jobs.get(running.id);
    expect(was).toMatchObject({
      state: 'failed',
      summary: 'The agent restarted during the build.',
    });
    await until(() => restarted.store.jobs.get(waiting.id)?.state === 'succeeded');
    expect(later.calls[0]?.cwd).toContain(waiting.id);

    const old = { ...(was as object), finishedAt: '2026-01-01T00:00:00.000Z' };
    await writeFile(join(folder, 'job.json'), JSON.stringify(old));
    const halfSent = join(agent.dir, 'jobs', 'half-sent');
    await mkdir(halfSent);
    await writeFile(join(halfSent, 'source.tar'), 'tar by');
    const swept = await startAgent(fakeTools(), { dir: agent.dir });
    expect(swept.store.jobs.has(running.id)).toBe(false);
    expect(existsSync(folder)).toBe(false);
    expect(existsSync(halfSent)).toBe(false);
    expect(swept.store.jobs.has(waiting.id)).toBe(true);
    expect(await readFile(join(swept.store.folder(waiting.id), 'job.json'), 'utf8')).toContain(
      'succeeded',
    );
    for (const a of [restarted, swept]) await new Promise((resolve) => a.server.close(resolve));
  });
});
