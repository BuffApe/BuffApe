import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Command } from 'commander';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { addChangeCommand } from './commands/change.ts';
import { t } from './commands/change-merge.en.ts';
import { defaultMergeTools, type MergeTools, mergeOne } from './commands/change-merge.ts';
import { checkMerged } from './commands/change-merge-after.ts';
import {
  boundedTail,
  failedChecks,
  failureText,
  type MergeFailure,
} from './commands/change-merge-failure.ts';
import { mergeRedactor, refusing } from './commands/merge-check.ts';
import { diagnosticText } from './commands/ui/chat/detail.ts';
import { onFactsChanged } from './commands/ui/merge-events.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { snapshotTextRedactor } from './commands/ui/snapshot-redaction.ts';
import { mergeText, mergeView } from './commands/ui/snapshot-view.ts';

const run = promisify(execFile);
const roots: string[] = [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (root: string, name: string, text: string) => {
  mkdirSync(join(root, name, '..'), { recursive: true });
  writeFileSync(join(root, name), text);
};
const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'fixture');
};
const PLANTED = 'planted-example-secret-1';
const MAIN_ONLY = 'main-only-planted-secret-2';
const NL = '\n';

/** A real install, offline, from the local `file:` packages of the fixture: no registry is used. */
const pnpmInstall = (cwd: string) =>
  execFileSync('pnpm', ['install', '--offline', '--ignore-scripts', '--no-frozen-lockfile'], {
    cwd,
    stdio: 'ignore',
    shell: true,
  });
const vendor = (where: string, name: string) => {
  write(
    where,
    `vendor/${name}/package.json`,
    `{"name":"${name}","version":"1.0.0","main":"i.js"}${NL}`,
  );
  write(where, `vendor/${name}/i.js`, `module.exports = {};${NL}`);
};
const manifest = (...names: string[]) =>
  JSON.stringify({
    type: 'module',
    dependencies: Object.fromEntries(names.map((name) => [name, `file:./vendor/${name}`])),
  });
/** An installed package without pnpm: in `node_modules`, which Git ignores. */
function installPackage(where: string, name: string) {
  write(where, `node_modules/${name}/package.json`, `{"name":"${name}","main":"i.js"}${NL}`);
  write(where, `node_modules/${name}/i.js`, `module.exports = {};${NL}`);
}

/**
 * A product installed at main (its `node_modules` is where the merged commit's bare checkout finds
 * it: the checkout sits inside `.git`, under the product). With `adds`, the product is installed by
 * pnpm (offline, from local `file:` packages) and the branch adds a package its app imports and
 * declares in `package.json`, installed only in the change's own worktree, as the studio's
 * worktrees are. `script` is the change's one done-when check.
 */
function product(script = `process.exit(0);${NL}`, adds = false) {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-sp35-'));
  roots.push(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.autocrlf', 'false');
  write(root, '.gitignore', ['node_modules/', '.env', 'wt/', ''].join(NL));
  write(root, 'buffcore.config.ts', `export default {};${NL}`);
  write(root, 'package.json', adds ? manifest('fixture-dep') : `{"type":"module"}${NL}`);
  write(root, '.env.example', `APE_PLANTED=${PLANTED}${NL}`);
  write(root, '.env', `MAIN_ONLY=${MAIN_ONLY}${NL}`);
  const app = (extra: string) =>
    `import 'fixture-dep';${NL}${extra}export default { product: { name: 'Fixture', buffcore: '0.8.0', platforms: ['web'], locales: ['en'], features: [] }, modules: [] };${NL}`;
  write(root, 'src/app.ts', app(''));
  const mainEnv = JSON.stringify(join(root, '.env'));
  write(
    root,
    'check.mjs',
    `import { existsSync, readFileSync } from 'node:fs';${NL}const main = ${mainEnv};${NL}${script}`,
  );
  write(
    root,
    'plan/changes/C-001-first.md',
    [
      '---',
      'id: C-001',
      'title: First',
      'milestone: M1',
      'type: feature',
      'touches: {}',
      'doneWhen:',
      '  - node check.mjs',
      '---',
      'Fixture checks.',
      '',
    ].join(NL),
  );
  if (adds) {
    vendor(root, 'fixture-dep');
    pnpmInstall(root);
  } else installPackage(root, 'fixture-dep');
  commit(root);
  const tree = join(root, 'wt');
  git(root, 'worktree', 'add', '--quiet', '-b', 'change/C-001-first', tree);
  write(tree, 'feature.txt', `change${NL}`);
  if (adds) {
    write(tree, 'src/app.ts', app(`import 'new-dep';${NL}`));
    write(tree, 'package.json', manifest('fixture-dep', 'new-dep'));
    vendor(tree, 'new-dep');
    pnpmInstall(tree);
  }
  commit(tree);
  return { root, tree, old: git(root, 'rev-parse', 'main') };
}
const tools = (extra: Partial<MergeTools> = {}): MergeTools => ({
  git: async (cwd, args) => (await run('git', args, { cwd })).stdout.trim(),
  check: defaultMergeTools.check,
  ...extra,
});
const untouched = (root: string, old: string) => {
  expect(git(root, 'rev-parse', 'main')).toBe(old);
  expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
};

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('a merge refused because its checks failed on the merged commit says why', () => {
  it('installs a branch-added package in the merged checkout, offline, and merges (SP41)', async () => {
    // Real: pnpm installs main and the branch's worktree; the merge installs the merged commit's
    // changed lockfile from local `file:` packages. Only the registry is absent.
    const { root, old } = product(undefined, true);
    const result = await mergeOne(root, 'C-001', tools());
    expect(result).toMatchObject({ ok: true });
    expect(git(root, 'rev-parse', 'main')).not.toBe(old);
    expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
    // Main's own packages are main's until a person installs them: the merge touched nothing there.
    expect(existsSync(join(root, 'node_modules', 'new-dep'))).toBe(false);
  }, 170_000);

  it('merges a product whose packages main has, and leaves nothing behind', async () => {
    const { root, old } = product();
    expect(await mergeOne(root, 'C-001', tools())).toMatchObject({ ok: true });
    expect(git(root, 'rev-parse', 'main')).not.toBe(old);
    expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
  }, 90_000);

  it('says the checks changed files, naming them', async () => {
    const { root, old } = product();
    const check = vi.fn(async (cwd: string) => {
      if (cwd.includes('ape-merge-')) write(cwd, 'junk.txt', 'x');
      return true;
    });
    const result = await mergeOne(root, 'C-001', { git: tools().git, check });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'changed' } });
    expect(result.ok === false && result.failure?.tail).toContain('junk.txt');
    untouched(root, old);
  }, 90_000);

  it('names the failing check, its exit code and a bounded redacted tail', async () => {
    const script = `
if (existsSync('block.txt')) {
  console.log('\\u001b[31mred line\\u001b[0m');
  console.log('ordinary line one');
  console.log('from the example settings: ' + process.env.APE_PLANTED);
  console.log('and its literal: ${PLANTED}');
  console.log('main only: ' + readFileSync(main, 'utf8'));
  console.log('rlo \\u202egnirts');
  console.log('Z'.repeat(1000000));
  for (let i = 0; i < 40; i++) console.log('filler ' + i);
  console.log('sk-abcdefghijklmnopqrstuv1234 ' + 'gh' + 'p_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
  console.log('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuv');
  console.log('Authorization: Bearer abcdef0123456789abcdef');
  console.log('postgres://admin:S3cretPass@db.example.test:5432/app password=hunter22secret');
  // A pipe's writes are asynchronous on Linux: end by itself, never with process.exit, so every
  // line above is delivered before the last one.
  await new Promise((resolve) => setTimeout(resolve, 300));
  console.error('final: password=hunter22secret from ' + readFileSync(main, 'utf8').trim());
  process.exitCode = 3;
}
`;
    const { root, tree } = product(script);
    // Passes on the branch; only the merged commit holds block.txt, which main gained since.
    expect(await tools().check(tree, 'C-001')).toBe(true);
    write(root, 'block.txt', `main moved on${NL}`);
    commit(root);
    const moved = git(root, 'rev-parse', 'main');
    const result = await mergeOne(root, 'C-001', tools());
    expect(result).toMatchObject({
      ok: false,
      reason: 'checks',
      failure: { kind: 'check', exitCode: 3 },
    });
    if (result.ok || !result.failure) throw new Error('no failure');
    const { tail, name } = result.failure;
    expect(name).toBeTruthy();
    expect(result.detail).toContain('exit code 3');
    expect(tail).toContain('final:');
    expect(tail.split(NL).length).toBeLessThanOrEqual(30);
    expect(Buffer.byteLength(tail)).toBeLessThanOrEqual(4096);
    for (const line of tail.split(NL)) expect(line.length).toBeLessThanOrEqual(301);
    // The notice's last line is the redacted final line.
    const banner = String(mergeView(result).detail);
    expect(banner.split(NL).at(-1)).toContain('final:');
    const planted = ['sk-abcdef', 'ghp_ABCDEF', 'eyJhbGci', 'abcdef0123456789abcdef'];
    planted.push('S3cretPass', 'hunter22secret', PLANTED, MAIN_ONLY, '\u202e', '\u001b');
    for (const text of [tail, JSON.stringify(mergeView(result)), mergeText(result), banner])
      for (const secret of planted) expect(text).not.toContain(secret);
    untouched(root, moved);
  }, 120_000);

  it('says nothing new when a check callback reports no reason (the old words, no failure)', async () => {
    const { root, old } = product();
    const result = await mergeOne(root, 'C-001', {
      git: tools().git,
      check: vi.fn(async (cwd: string) => !cwd.includes('ape-merge-')),
    });
    expect(result).toMatchObject({
      ok: false,
      reason: 'checks',
      detail: 'The change checks failed on the merged commit. Main has not moved.',
    });
    expect(result).not.toHaveProperty('failure');
    expect(mergeView(result)).toBe(result);
    untouched(root, old);
  }, 60_000);

  it('answers the studio route and --json with the full tail, and the notice with its last line', async () => {
    const { root, old } = product();
    const tail = `boom first line${NL}second line`;
    const failing: MergeTools['check'] = async (cwd, _change, _report, _measure, failed) => {
      if (!cwd.includes('ape-merge-')) return true;
      failed?.({ kind: 'check', name: 'Check', exitCode: 3, tail });
      return false;
    };
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(failing);
    const route = mergeRoutes(root)[0];
    // A merge changes main's checkout: the studio's held level and unsaved files are dropped.
    const seen: string[] = [];
    const off = onFactsChanged((facts) => seen.push(facts.join('+')));
    const answer = await route?.handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ change: 'C-001' }),
    });
    off();
    expect(seen).toEqual(['levels+unsaved']);
    expect(answer).toMatchObject({
      status: 409,
      body: {
        reason: 'checks',
        failure: { kind: 'check', exitCode: 3, tail },
        detail: expect.stringMatching(/exit code 3[\s\S]*What failed:\nsecond line$/),
      },
    });
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command();
    addChangeCommand(program);
    await program.parseAsync(['change', 'merge', 'C-001', '--json'], { from: 'user' });
    const printed = JSON.parse(String(log.mock.calls.at(-1)?.[0]));
    expect(printed).toMatchObject({ reason: 'checks', failure: { tail } });
    expect(printed.detail).not.toContain('boom first line');
    await program.parseAsync(['change', 'merge', 'C-001'], { from: 'user' });
    expect(String(log.mock.calls.at(-1)?.[0])).toContain('boom first line');
    expect(existsSync(join(root, '.git', 'ape-merge.lock'))).toBe(false);
    untouched(root, old);
  }, 90_000);

  it('reads the primary checkout settings when main is checked out nowhere', () => {
    const { root } = product();
    git(root, 'switch', '--quiet', '--detach');
    const redact = mergeRedactor(join(root, 'wt'));
    expect(redact(`x ${MAIN_ONLY} y`)).not.toContain(MAIN_ONLY);
  });
});

describe('the words for a failure', () => {
  const start = (tail: string): MergeFailure => ({ kind: 'start', tail });
  it.each([
    ["Cannot find package 'new-dep' imported from /a/b.js", true],
    ["Cannot find module '@scope/pkg'", true],
    ["Cannot find module '/repo/gen/routes.js' imported from /a/b.js", false],
    ["Cannot find module '../gen/routes.js'", false],
    ["Cannot find module './x'", false],
    ["Cannot find module 'C:\\gen\\routes.js'", false],
    ["Cannot find module 'node:nope'", false],
    ["Cannot find module 'file:///x.js'", false],
    ['Cannot find module ~/x and the checks failed', false],
  ])('%s: the missing-package hint is %s', (tail, hint) => {
    const detail = failedChecks('after', start(tail)).detail;
    expect(detail.includes("needs a package that the main checkout doesn't have")).toBe(hint);
    if (!hint) expect(detail).toContain('could not run to the end');
  });
  it('words a timeout in a closed sentence', () => {
    const refused = failedChecks('after', { kind: 'timeout', seconds: 30, tail: '' });
    expect(refused.detail).toContain('timed out after 30 s');
  });
  it('names `tail` as the one free-text key, with the check name a filtered label', () => {
    type FreeStringKeys<T> = {
      [K in keyof T]-?: string extends NonNullable<T[K]> ? K : never;
    }[keyof T];
    expectTypeOf<FreeStringKeys<MergeFailure>>().toEqualTypeOf<'name' | 'tail'>();
  });
});

// A runaway pattern takes seconds; a slow shared CI runner takes a few hundred milliseconds.
const LIMIT_MS = 1_000;

describe('boundedTail', () => {
  const same = (text: string) => text;
  const text = snapshotTextRedactor(['hidden-value-123']);
  it('redacts a JSON-shaped output as plain text: a secret in a value, in a key, a hidden character', () => {
    expect(boundedTail(JSON.stringify({ 'hidden-value-123': true }), text)).not.toContain(
      'hidden-value-123',
    );
    expect(boundedTail(JSON.stringify({ a: 'x hidden-value-123 y' }), text)).not.toContain(
      'hidden-value-123',
    );
    expect(boundedTail(JSON.stringify({ 'a\u202eb': 'x' }), text)).not.toContain('\u202e');
  });
  it('redacts across a broken % escape and across wrapped lines, keeping the rest', () => {
    const tail = boundedTail(
      `broken %E0%A4%A${NL}hidden-val${NL}ue-123${NL}real error here 100% done %41`,
      text,
    );
    expect(tail).not.toContain('hidden-val');
    expect(tail).not.toContain('ue-123');
    expect(tail).toContain('real error here');
    expect(tail).toContain('100% done %41');
  });
  it('redacts a secret a JSON text spells with escapes', () => {
    const BS = String.fromCharCode(92);
    const both = snapshotTextRedactor(['hidden-value-123', 'hidden/value-123']);
    for (const spelled of [
      `{"k":"${BS}u0068idden-value-123"}`,
      `{"${BS}u0068idden-value-123":true}`,
      `{"k":"hidden${BS}/value-123"}`,
      `prefix${NL}{"k":["${BS}u0068idden-value-123"]}`,
    ])
      expect(boundedTail(spelled, both), spelled).not.toMatch(/idden.value-123/);
  });
  it('redacts a hidden value that a launch id makes the scrubber decode from unicode escapes', () => {
    const BS = String.fromCharCode(92);
    const id = `ape-${'a'.repeat(32)}`;
    const shown = boundedTail(
      `x ${BS}u0068idden-value-123 ${id}${NL}next line`,
      snapshotTextRedactor(['hidden-value-123']),
    );
    expect(shown).not.toMatch(/idden.value-123/);
    expect(shown).toContain('next line');
    expect(shown).toContain('launchid');
  });
  it('is fast on pathological inputs of the largest size the patterns see, and keeps no URL credential', () => {
    const full = 8 * 1024;
    for (const line of [
      'x.'.repeat(full / 2),
      'a-'.repeat(full / 2),
      'a+'.repeat(full / 2),
      'a'.repeat(full - 4000) + '://x'.repeat(1000),
      'Cookie: '.repeat(full / 8),
    ]) {
      const started = performance.now();
      boundedTail(line, text);
      expect(performance.now() - started).toBeLessThan(LIMIT_MS);
    }
    expect(boundedTail('db at postgres://admin:S3cret@host/x', text)).not.toContain('S3cret');
  });
  it('bounds the text AFTER normalizing it: characters that spell as four stay fast and keep the end', () => {
    const wide = `${'㏂'.repeat(100)}${NL}`.repeat(200);
    for (const input of ['㏂'.repeat(8192), `${wide}last line`]) {
      const started = performance.now();
      const shown = boundedTail(input, text);
      expect(performance.now() - started).toBeLessThan(LIMIT_MS);
      expect(shown.length).toBeLessThanOrEqual(4096);
    }
    expect(boundedTail(`${wide}last line`, text)).toContain('last line');
  });
  it('never shows an empty tail for output it could not show: a fixed sentence says why', () => {
    // One line past the read bound, with no newline in its last 8 KB: nothing safe is left to show.
    const long = boundedTail(`${'Z'.repeat(100_000)}final: x`, text);
    expect(long).toBe(t('change.merge.tailLong'));
    // A redactor that fails.
    const failing = boundedTail('some output', () => {
      throw new Error('boom');
    });
    expect(failing).toBe(t('change.merge.tailWithheld'));
    expect(boundedTail('', text)).toBe('');
  });
  it('shows nested JSON as text, quickly, and re-renders only small JSON', () => {
    const started = performance.now();
    const nested = boundedTail('['.repeat(4096) + ']'.repeat(4096), text);
    expect(performance.now() - started).toBeLessThan(LIMIT_MS);
    expect(nested.length).toBeLessThanOrEqual(301);
    const small = JSON.stringify({ a: [1, { b: 'hidden-value-123' }] });
    expect(boundedTail(small, text)).not.toContain('hidden-value-123');
  });
  it('hides a setting that holds %, ‰ or the replacement character as written', () => {
    for (const value of [
      'abc%8F123secretval',
      'x%C3secretvalue',
      'ab%E0%A4%Axy-secret',
      'a‰b-secret9',
      'x�secret1',
    ]) {
      const shown = boundedTail(
        `error: value ${value} rejected${NL}next line`,
        snapshotTextRedactor([value]),
      );
      expect(shown, value).not.toContain('secret');
      expect(shown).toContain('next line');
    }
  });
  it('never cuts the 4 KB tail inside an emoji', () => {
    for (const count of [99, 100, 133, 150]) {
      const tail = boundedTail(Array.from({ length: 30 }, () => '😀'.repeat(count)).join(NL), text);
      expect(tail.isWellFormed(), String(count)).toBe(true);
      expect(Buffer.byteLength(tail)).toBeLessThanOrEqual(4096);
    }
  });
  it('hides a whole NAME=value token however long its name, and leaves prose alone', () => {
    const long = `${'A_VERY_LONG_NAME_'.repeat(4)}PASSWORD=pw123secret`;
    expect(diagnosticText(long)).not.toMatch(/pw123/);
    expect(diagnosticText('//reg.example.test/:_auth=abc123def')).not.toContain('abc123def');
    // A labelled pair inside another pair's value is still found.
    expect(diagnosticText('final: password=hunter22secret')).not.toContain('hunter22');
    expect(diagnosticText('{"error":{"message":"api_key=short-credential"}}')).not.toContain(
      'short-credential',
    );
    for (const prose of [
      'Basic information is required',
      'The token expired yesterday',
      'no secrets: none here',
    ]) {
      expect(diagnosticText(prose)).toBe(prose);
    }
  });
  it('cuts the notice line by code points, never inside an emoji', () => {
    const banner = failureText('x', { tail: `a${NL}${'😀'.repeat(200)}` }, true);
    const shown = banner.split(NL).at(-1) ?? '';
    expect([...shown]).toHaveLength(160);
    expect(shown.isWellFormed()).toBe(true);
    expect(boundedTail('😀'.repeat(400), text).isWellFormed()).toBe(true);
  });
  it('hides the product root settings of a product in a subfolder in a changed-files tail', async () => {
    const SUB = 'sub-only-secret-3';
    const root = mkdtempSync(join(tmpdir(), 'buffcore-sp35-'));
    roots.push(root);
    git(root, 'init', '--quiet', '-b', 'main');
    git(root, 'config', 'user.name', 'Fixture');
    git(root, 'config', 'user.email', 'fixture@example.test');
    git(root, 'config', 'commit.gpgsign', 'false');
    write(root, '.gitignore', ['.env', 'wt/', ''].join(NL));
    write(root, 'sub/buffcore.config.ts', `export default {};${NL}`);
    write(root, 'sub/.env', `SUB_ONLY=${SUB}${NL}`);
    commit(root);
    const path = join(root, 'wt');
    git(root, 'worktree', 'add', '--quiet', '--detach', path);
    const check = async (cwd: string) => {
      write(cwd, `leak-${SUB}.txt`, 'x');
      return true;
    };
    const result = await checkMerged(path, 'C-001', 'sub', git(path, 'rev-parse', 'HEAD'), {
      git: tools().git,
      check,
    });
    expect(result).toMatchObject({ failure: { kind: 'changed' } });
    const tail = result && !result.ok ? (result.failure?.tail ?? '') : '';
    expect(tail).toContain('leak-');
    expect(tail).not.toContain(SUB);
  });
  it('hides all output when the settings cannot be read (not a repository)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'buffcore-sp35-'));
    roots.push(dir);
    expect(() => mergeRedactor(dir)).toThrow();
    expect(boundedTail('anything', refusing(dir))).toBe(t('change.merge.tailWithheld'));
  });
  it('hides keys and credentials the settings do not name', () => {
    const lines = [
      `Authorization: Basic ${'dXNlcjpwYXNzd29yZA=='}`,
      `key ${'AI'}${'za'}${'C'.repeat(35)} and ${'AK'}${'IA'}${'D'.repeat(16)}`,
      'DB_PASSWORD=hunter33secret',
      `//registry.example.test/:_auth${'Token'}=tok44secret`,
      `-----BEGIN ${'PRIVATE'} KEY-----`,
      'MIIEvQIBADANBgkq',
      `-----END ${'PRIVATE'} KEY-----`,
      'the end',
    ];
    const tail = boundedTail(lines.join(NL), text);
    for (const secret of ['dXNlcjpw', 'CCCCCCCC', 'DDDDDDDD', 'hunter33', 'tok44secret', 'MIIEvQ'])
      expect(tail).not.toContain(secret);
    expect(tail).toContain('the end');
  });
  it('caps a 1 MB output and 10 000 lines fast, keeping the end', () => {
    const started = Date.now();
    const big = boundedTail(`${'A'.repeat(1_000_000)}${NL}the end`, same);
    const many = boundedTail(Array.from({ length: 10_000 }, (_, i) => `line ${i}`).join(NL), same);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(big).toBe('the end');
    expect(many.split(NL)).toHaveLength(30);
    expect(many.endsWith('line 9999')).toBe(true);
  });
  it('drops the partial first line of a cut, and all of a cut with no line break', () => {
    expect(boundedTail(`${'word '.repeat(20_000)}${NL}the end`, same)).toBe('the end');
    expect(boundedTail('word '.repeat(20_000), same)).toBe(t('change.merge.tailLong'));
  });
  it('caps lines at 300 characters and the whole at 4 KB', () => {
    const tail = boundedTail(Array.from({ length: 30 }, () => 'é'.repeat(299)).join(NL), same);
    expect(Buffer.byteLength(tail)).toBeLessThanOrEqual(4096);
    expect(boundedTail('ab '.repeat(300), same).length).toBe(301);
  });
  it('shows nothing for no output', () => {
    expect(boundedTail(undefined, same)).toBe('');
    expect(boundedTail('', same)).toBe('');
  });
});
