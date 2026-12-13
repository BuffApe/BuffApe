import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { versionAnswerSchema } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { UiRequest } from './commands/ui/routes.ts';
import { versionAnswer, versionRoutes } from './commands/ui/version-route.ts';
import { readState, updateState } from './community-state.ts';

const HIGHLIGHTS = [
  {
    version: '0.9.2',
    date: '2027-01-20',
    lines: [
      { kind: 'new', text: 'A blog.' },
      { kind: 'fixed', text: 'The chat keeps its place.' },
    ],
    notesFor: ['ai'],
  },
  {
    version: '0.9.1',
    date: '2027-01-10',
    lines: [{ kind: 'better', text: 'Calmer top bar.' }],
    notesFor: ['payments'],
  },
  { version: '0.9.0', date: '2027-01-01', lines: [{ kind: 'new', text: 'Old.' }], notesFor: [] },
];
const SECURITY = [
  {
    version: '0.9.3',
    date: '2027-01-22',
    lines: [{ kind: 'security', text: 'Sign-in is safer.' }],
    notesFor: [],
  },
  ...HIGHLIGHTS,
];

let server: Server;
let registry = '';
let requests = 0;
let manifest: unknown = {};
beforeAll(async () => {
  server = createServer((_request, response) => {
    requests++;
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(manifest));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => new Promise((done) => server.close(done)));

let work = '';
let home = '';
let root = '';
let clock = new Date(2027, 0, 21, 9);
const env = () => ({
  npm_config_registry: registry,
  NPM_CONFIG_USERCONFIG: join(work, 'no-user.npmrc'),
});
const options = () => ({ env: env(), home, now: () => clock });

function pin(version: string) {
  writeFileSync(
    join(root, 'buffcore.config.ts'),
    `export default { buffcore: '${version}', features: ['ai'] };\n`,
  );
}
function cache(
  version: string,
  highlights: unknown,
  repository = 'git+https://github.com/o/r.git',
) {
  updateState((state) => {
    state.lastCheck = {
      at: clock.toISOString(),
      registry,
      latest: { version, highlights: highlights as never, repository },
    };
  }, home);
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'ape-version-'));
  home = join(work, 'config');
  root = join(work, 'product');
  const cli = join(root, 'node_modules', '@buffcore', 'cli');
  mkdirSync(cli, { recursive: true });
  writeFileSync(join(cli, 'package.json'), JSON.stringify({ displayName: 'Studio' }));
  pin('0.9.0');
  requests = 0;
  manifest = { version: '0.9.2', highlights: HIGHLIGHTS };
  clock = new Date(2027, 0, 21, 9);
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

async function post(body: unknown) {
  const route = versionRoutes(root, options()).find((r) => r.method === 'POST');
  return route?.handle({ body: async () => body } as unknown as UiRequest);
}

describe('the version route', () => {
  it('answers from the cache, never waiting on the registry, and refreshes behind', async () => {
    const first = await versionAnswer(root, options());
    expect(first).toEqual({ news: null, now: null, check: 'on' });
    await expect.poll(() => readState(home).lastCheck?.latest?.version).toBe('0.9.2');
    expect(requests).toBe(1);
    const answer = versionAnswerSchema.parse(await versionAnswer(root, options()));
    expect(answer.news).toEqual({
      product: 'Studio',
      current: '0.9.0',
      latest: '0.9.2',
      behind: 2,
      security: false,
      lines: [
        { kind: 'new', text: 'A blog.' },
        { kind: 'fixed', text: 'The chat keeps its place.' },
        { kind: 'better', text: 'Calmer top bar.' },
      ],
      stepsFor: ['ai'],
      skipped: false,
      changelogUrl: null,
    });
    // Under a day old: no second request.
    await versionAnswer(root, options());
    expect(requests).toBe(1);
  });

  it('skip holds until the next release', async () => {
    cache('0.9.2', HIGHLIGHTS);
    expect((await post({ action: 'skip', version: '0.9.1' }))?.status).toBe(409);
    const skipped = await post({ action: 'skip', version: '0.9.2' });
    expect(skipped?.status).toBe(200);
    expect((skipped as { body: { news: { skipped: boolean } } }).body.news.skipped).toBe(true);
    clock = new Date(2027, 1, 21);
    expect((await versionAnswer(root, options())).news?.skipped).toBe(true);
    await expect.poll(() => requests).toBe(1);
    // The next release: the next day's check finds it, and the chip comes back.
    manifest = {
      version: '0.9.3',
      highlights: SECURITY,
      repository: 'git+https://github.com/o/r.git',
    };
    clock = new Date(2027, 1, 23);
    await versionAnswer(root, options());
    await expect.poll(() => readState(home).lastCheck?.latest?.version).toBe('0.9.3');
    expect((await versionAnswer(root, options())).news).toMatchObject({
      latest: '0.9.3',
      skipped: false,
      changelogUrl: 'https://github.com/o/r/blob/v0.9.3/CHANGELOG.md',
    });
  });

  it('a security release is put off for a week, then returns', async () => {
    manifest = { version: '0.9.3', highlights: SECURITY };
    cache('0.9.3', SECURITY);
    expect((await versionAnswer(root, options())).news?.security).toBe(true);
    await post({ action: 'skip', version: '0.9.3' });
    clock = new Date(2027, 0, 27, 9);
    expect((await versionAnswer(root, options())).news?.skipped).toBe(true);
    clock = new Date(2027, 0, 28, 10);
    expect((await versionAnswer(root, options())).news?.skipped).toBe(false);
  });

  it('after an upgrade, shows what is new once, until seen', async () => {
    cache('0.9.2', HIGHLIGHTS);
    await versionAnswer(root, options());
    expect(readState(home).running[resolve(root)]).toBe('0.9.0');
    pin('0.9.2');
    const after = await versionAnswer(root, options());
    expect(after.news).toBeNull();
    expect(after.now).toEqual({
      product: 'Studio',
      current: '0.9.2',
      lines: [
        { kind: 'new', text: 'A blog.' },
        { kind: 'fixed', text: 'The chat keeps its place.' },
        { kind: 'better', text: 'Calmer top bar.' },
      ],
    });
    expect((await post({ action: 'seen' }))?.body).toMatchObject({ now: null });
    expect((await versionAnswer(root, options())).now).toBeNull();
  });

  it('the switch turns the check off; APE_UPDATE_CHECK=0 locks it', async () => {
    cache('0.9.2', HIGHLIGHTS);
    expect((await post({ action: 'check', on: false }))?.body).toMatchObject({
      check: 'off',
      news: null,
    });
    expect(readState(home).versionCheck).toBe(false);
    await post({ action: 'check', on: true });
    const locked = { env: { ...env(), APE_UPDATE_CHECK: '0' }, home, now: () => clock };
    expect(await versionAnswer(root, locked)).toMatchObject({ check: 'locked', news: null });
    const route = versionRoutes(root, locked).find((r) => r.method === 'POST');
    const answer = await route?.handle({
      body: async () => ({ action: 'check', on: true }),
    } as unknown as UiRequest);
    expect(answer?.status).toBe(409);
    expect((await post({ action: 'nope' }))?.status).toBe(400);
  });
});
