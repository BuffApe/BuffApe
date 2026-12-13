import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkOff, registryFor } from './commands/update-check.ts';
import {
  changelogLink,
  noticeOnceADay,
  updateNotice,
  withUpdateNotice,
} from './commands/update-notice.ts';
import { runCheck } from './commands/upgrade-check.ts';
import { installId, readState, stateFile, updateState } from './community-state.ts';

const HIGHLIGHTS = [
  {
    version: '0.9.2',
    date: '2027-01-20',
    lines: [
      { kind: 'new', text: 'Pages load faster.' },
      { kind: 'new', text: 'A blog.' },
      { kind: 'fixed', text: 'The chat keeps its place.' },
    ],
    notesFor: ['ai'],
  },
  {
    version: '0.9.1',
    date: '2027-01-10',
    lines: [{ kind: 'better', text: 'Calmer top bar.' }],
    notesFor: ['every'],
  },
  { version: '0.9.0', date: '2027-01-01', lines: [{ kind: 'new', text: 'Old.' }], notesFor: [] },
];

/** The fake registry: serves `@buffcore/cli`'s `latest` and counts every request. */
let server: Server;
let registry = '';
let requests: string[] = [];
let manifest: Record<string, unknown> = {};

beforeAll(async () => {
  server = createServer((request, response) => {
    requests.push(request.url ?? '');
    if (request.url !== '/@buffcore%2fcli/latest') return void response.writeHead(404).end();
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(manifest));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => new Promise((done) => server.close(done)));

let work = '';
let home = '';
let product = '';
/** Never this computer's own ~/.npmrc. */
const noUser = () => ({ NPM_CONFIG_USERCONFIG: join(work, 'no-user.npmrc') });
const env = () => ({ npm_config_registry: registry, ...noUser() });
const now = new Date(2027, 0, 21, 9);

/** A product pinned to 0.9.0 (two releases behind), its CLI installed from a registry. */
function makeProduct(features = "['ai']") {
  const root = join(work, 'product');
  const cli = join(root, 'node_modules', '@buffcore', 'cli');
  mkdirSync(cli, { recursive: true });
  writeFileSync(join(cli, 'package.json'), JSON.stringify({ displayName: 'Studio' }));
  writeFileSync(
    join(root, 'buffcore.config.ts'),
    `export default { buffcore: '0.9.0', features: ${features} };\n`,
  );
  return root;
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'ape-update-'));
  home = join(work, 'config');
  product = makeProduct();
  requests = [];
  manifest = {
    version: '0.9.2',
    highlights: HIGHLIGHTS,
    repository: { url: 'git+https://github.com/o/r.git' },
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(work, { recursive: true, force: true });
});

describe('the version check', () => {
  it('--check lists both releases since the product, newest first, and the steps', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await runCheck(product, false, { env: env(), home, now })).toBe(true);
    const out = String(log.mock.calls[0]?.[0]);
    expect(out).toContain("Studio 0.9.2 is out (you're on 0.9.0): 2 new, 1 better, 1 fixed.");
    expect(out.indexOf('v0.9.2 (2027-01-20)')).toBeLessThan(out.indexOf('v0.9.1 (2027-01-10)'));
    expect(out).toContain('  Fixed · The chat keeps its place.');
    expect(out).not.toContain('Old.');
    expect(out).toContain('steps to do from 2 releases: v0.9.1, v0.9.2');
    expect(out).toContain('more than one step');
    expect(out).toContain('https://github.com/o/r/blob/v0.9.2/CHANGELOG.md');
  });

  it('--check --json gives the structure, with updateNotice as a field', async () => {
    product = makeProduct("['payments']");
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await runCheck(product, true, { env: env(), home, now });
    const result = JSON.parse(String(log.mock.calls[0]?.[0]));
    expect(result).toMatchObject({ current: '0.9.0', latest: '0.9.2' });
    expect(result.summary.steps).toEqual(['0.9.1']);
    expect(result.summary.releases.map((r: { version: string }) => r.version)).toEqual([
      '0.9.2',
      '0.9.1',
    ]);
    expect(result.updateNotice).toMatch(/^Studio 0\.9\.2 is out/);
  });

  it('prints the line once a day per product, from one request a day per computer', async () => {
    const options = { env: env(), home, now };
    expect(await noticeOnceADay(product, options)).toBe(
      "Studio 0.9.2 is out (you're on 0.9.0): 2 new, 1 better, 1 fixed. ape upgrade --check shows what's in it.",
    );
    expect(await noticeOnceADay(product, options)).toBeNull();
    expect(await updateNotice(product, options)).toMatch(/^Studio 0\.9\.2/);
    const tomorrow = new Date(2027, 0, 22, 10);
    expect(await noticeOnceADay(product, { ...options, now: tomorrow })).toMatch(/^Studio/);
    expect(requests).toHaveLength(2);
  });

  it('APE_UPDATE_CHECK=0, CI, the switch and a linked product make no request', async () => {
    for (const off of [{ APE_UPDATE_CHECK: '0' }, { CI: 'true' }])
      expect(await noticeOnceADay(product, { env: { ...env(), ...off }, home, now })).toBeNull();
    updateState((state) => {
      state.versionCheck = false;
    }, home);
    expect(await updateNotice(product, { env: env(), home, now })).toBeNull();
    updateState((state) => {
      state.versionCheck = true;
    }, home);
    rmSync(join(product, 'node_modules'), { recursive: true });
    expect(checkOff(product, env(), home)).toBe('linked');
    expect(await updateNotice(product, { env: env(), home, now })).toBeNull();
    expect(requests).toEqual([]);
  });

  it('is quiet offline, and says so only when a person asked', async () => {
    const closed = { npm_config_registry: 'http://127.0.0.1:9/', ...noUser() };
    expect(await updateNotice(product, { env: closed, home, now })).toBeNull();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await runCheck(product, false, { env: closed, home, now })).toBe(false);
    expect(String(log.mock.calls[0]?.[0])).toContain("Couldn't reach http://127.0.0.1:9/");
  });

  it('without highlights, gives the version and the changelog at that version', async () => {
    manifest = { version: '0.9.2', repository: 'https://github.com/o/r' };
    expect(await updateNotice(product, { env: env(), home, now })).toBe(
      "Studio 0.9.2 is out (you're on 0.9.0). What's in it: https://github.com/o/r/blob/v0.9.2/CHANGELOG.md",
    );
    expect(changelogLink(null, '1.0.0')).toBeNull();
  });

  it('says nothing for a skipped release or a product already on the newest', async () => {
    updateState((state) => {
      state.skipped = '0.9.2';
    }, home);
    expect(await updateNotice(product, { env: env(), home, now })).toBeNull();
    manifest = { version: '0.9.0' };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await runCheck(product, false, { env: env(), home, now });
    expect(String(log.mock.calls[0]?.[0])).toBe('Studio 0.9.0 is the newest release.');
  });

  it('asks the registry npm and pnpm configure: @buffcore:registry, then the environment, then registry=', () => {
    expect(registryFor(product, { npm_config_registry: 'http://a.test', ...noUser() })).toBe(
      'http://a.test/',
    );
    writeFileSync(join(product, '.npmrc'), 'registry=http://b.test/\n');
    expect(registryFor(product, { npm_config_registry: 'http://a.test', ...noUser() })).toBe(
      'http://a.test/',
    );
    const user = join(work, 'user.npmrc');
    writeFileSync(user, '@buffcore:registry=http://u.test\n');
    expect(registryFor(product, { NPM_CONFIG_USERCONFIG: user })).toBe('http://u.test/');
    writeFileSync(
      join(product, '.npmrc'),
      'registry=http://b.test/\n@buffcore:registry=http://c.test/\n',
    );
    expect(
      registryFor(product, { npm_config_registry: 'http://a.test', NPM_CONFIG_USERCONFIG: user }),
    ).toBe('http://c.test/');
    rmSync(join(product, '.npmrc'));
    expect(registryFor(product, { NPM_CONFIG_USERCONFIG: join(work, 'none') })).toMatch(
      /^https:\/\/registry\.npmjs/,
    );
  });

  it('checks a product whose .npmrc scopes @buffcore to a lab registry against that one', async () => {
    writeFileSync(join(product, '.npmrc'), `@buffcore:registry=${registry}\n`);
    const elsewhere = { npm_config_registry: 'http://127.0.0.1:9/', ...noUser() };
    expect(await updateNotice(product, { env: elsewhere, home, now })).toMatch(/^Studio 0\.9\.2/);
    expect(requests).toEqual(['/@buffcore%2fcli/latest']);
  });

  it('drops highlights of the wrong shape from the registry', async () => {
    manifest = {
      version: '0.9.2',
      highlights: [
        HIGHLIGHTS[0],
        { version: 3 },
        { ...HIGHLIGHTS[1], lines: [{ kind: 'odd', text: 'x' }] },
      ],
    };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await runCheck(product, true, { env: env(), home, now });
    const result = JSON.parse(String(log.mock.calls[0]?.[0]));
    expect(result.summary.releases.map((r: { version: string }) => r.version)).toEqual(['0.9.2']);
  });

  it('never throws when the config folder cannot be written', async () => {
    const blocked = join(work, 'a-file');
    writeFileSync(blocked, '');
    const options = { env: env(), home: blocked, now };
    expect(await noticeOnceADay(product, options)).toMatch(/^Studio/);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await runCheck(product, false, options)).toBe(true);
    expect(log).toHaveBeenCalled();
  });

  it('carries the line into a JSON answer only when there is one', () => {
    expect(withUpdateNotice({ product: 'p' }, 'line')).toEqual({
      product: 'p',
      updateNotice: 'line',
    });
    expect(withUpdateNotice({ product: 'p' }, null)).toEqual({ product: 'p' });
  });
});

describe('the local state', () => {
  it('reads a corrupt file as empty, and makes the install ID once, lazily', () => {
    expect(readState(home).install).toBeNull();
    mkdirSync(home, { recursive: true });
    writeFileSync(stateFile(home), '{not json');
    expect(readState(home)).toMatchObject({ install: null, versionCheck: true, usage: null });
    const first = installId(home, now);
    expect(first.since).toBe(now.toISOString());
    expect(installId(home)).toEqual(first);
    writeFileSync(stateFile(home), '[]');
    expect(readState(home).noticeShown).toEqual({});
  });

  it('checks each field, and reads one of the wrong type as its default', () => {
    mkdirSync(home, { recursive: true });
    writeFileSync(
      stateFile(home),
      JSON.stringify({
        noticeShown: null,
        usage: 'maybe',
        versionCheck: 'yes',
        install: { id: 1 },
        skipped: '0.9.1',
        lastCheck: { at: 'then', registry: 'r', latest: 5 },
      }),
    );
    expect(readState(home)).toMatchObject({
      noticeShown: {},
      usage: null,
      versionCheck: true,
      install: null,
      skipped: '0.9.1',
      lastCheck: { at: 'then', registry: 'r', latest: null },
    });
    writeFileSync(
      stateFile(home),
      JSON.stringify({
        lastCheck: { at: 'then', registry: 'r', latest: { version: '1.0.0', highlights: 'no' } },
      }),
    );
    expect(readState(home).lastCheck?.latest).toEqual({
      version: '1.0.0',
      highlights: null,
      repository: null,
    });
  });
});
