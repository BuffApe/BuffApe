import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { parseAgentsFile } from './commands/agents-file.ts';
import * as discovery from './commands/ui/chat/find.ts';
import { who, whoResult, whoToolDescription } from './commands/who.ts';

const fixture = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', () => ({ findRoot: () => fixture.root }));
const sandbox = resolve('.ape/mf1-who');
const original =
  '---\ndefault: claude\nwork: { coding: codex }\nlevel: guide\nmodel: { coding: saved-model }\neffort: { coding: high }\n---\n';
const ready = async () => [{ id: 'codex' as const, state: 'ready' as const }];
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

async function product(git = true) {
  const root = await mkdtemp(join(sandbox, 'product-'));
  fixture.root = root;
  await mkdir(join(root, 'plan'));
  await writeFile(join(root, 'plan/agents.md'), original);
  if (git)
    for (const args of [
      ['init', '-qb', 'main'],
      ['config', 'user.email', 'test@example.test'],
      ['config', 'user.name', 'Test'],
      ['config', 'core.hooksPath', '.no-hooks'],
      ['add', '.'],
      ['commit', '-qm', 'settings'],
    ])
      execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
  return root;
}

it.each(['en', 'es'])('who explains differing sources in text and JSON (%s)', async (locale) => {
  const root = await product();
  await writeFile(
    join(root, 'plan/agents.md'),
    original
      .replace('level: guide', 'level: lead')
      .replace('saved-model', 'draft-model')
      .replace('coding: codex', 'coding: claude'),
  );
  vi.stubEnv('LC_ALL', locale);
  vi.spyOn(discovery, 'findAgents').mockImplementation(ready);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const notice =
    locale === 'en'
      ? "plan/agents.md has changes that main does not have; only main's counts"
      : 'plan/agents.md tiene cambios que main no tiene; solo cuenta el archivo guardado en main';
  await who('coding', { json: true });
  const result = JSON.parse(String(log.mock.calls[0]?.[0]));
  expect(result).toMatchObject({
    agentsDiffer: true,
    notice,
    model_effort_from: 'main',
    work_level_from: 'working',
  });
  expect(result.settings).toMatchObject({
    model: { coding: 'saved-model' },
    effort: { coding: 'high' },
    work: { coding: 'claude' },
    level: 'lead',
  });
  log.mockClear();
  await who('coding', {});
  expect(log.mock.calls.filter(([line]) => line === notice)).toHaveLength(1);
});

it('who has no difference fields when the files match', async () => {
  const result = await whoResult('coding', await product(), ready);
  for (const key of ['agentsDiffer', 'notice', 'model_effort_from', 'work_level_from'])
    expect(result).not.toHaveProperty(key);
});

it.each(['en', 'es'].flatMap((locale) => [false, true].map((json) => ({ locale, json }))))(
  'who compares contents across all five file states ($locale, json=$json)',
  async ({ locale, json }) => {
    vi.stubEnv('LC_ALL', locale);
    vi.spyOn(discovery, 'findAgents').mockImplementation(ready);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const notice =
      locale === 'en'
        ? "plan/agents.md has changes that main does not have; only main's counts"
        : 'plan/agents.md tiene cambios que main no tiene; solo cuenta el archivo guardado en main';
    for (const kind of [
      'ignored equal',
      'ignored different',
      'tracked modified',
      'tracked equal',
      'staged different',
    ]) {
      const root = await product();
      const git = (...args: string[]) =>
        execFileSync('git', args, {
          cwd: root,
          encoding: 'utf8',
          stdio: 'pipe',
          windowsHide: true,
        });
      const different = kind.endsWith('different') || kind === 'tracked modified';
      if (kind.startsWith('ignored')) {
        git('rm', '--cached', 'plan/agents.md');
        await writeFile(join(root, '.git/info/exclude'), 'plan/agents.md\n');
        expect(git('ls-files', '--', 'plan/agents.md').trim()).toBe('');
        expect(git('check-ignore', '--', 'plan/agents.md').trim()).toBe('plan/agents.md');
      }
      await writeFile(
        join(root, 'plan/agents.md'),
        different ? `${original}# A comment\n` : original,
      );
      if (kind === 'staged different') git('add', 'plan/agents.md');
      log.mockClear();
      await who('coding', { json });
      expect.soft(process.exitCode, kind).toBe(0);
      if (json) {
        const result = JSON.parse(String(log.mock.calls[0]?.[0]));
        if (different)
          expect.soft(result, kind).toMatchObject({
            agentsDiffer: true,
            notice,
            model_effort_from: 'main',
            work_level_from: 'working',
          });
        else
          for (const key of ['agentsDiffer', 'notice', 'model_effort_from', 'work_level_from'])
            expect.soft(result, kind).not.toHaveProperty(key);
      } else {
        expect
          .soft(
            log.mock.calls.filter(([line]) => line === notice),
            kind,
          )
          .toHaveLength(different ? 1 : 0);
      }
    }
  },
  30_000,
);

it.each(['en', 'es'].flatMap((locale) => [false, true].map((json) => ({ locale, json }))))(
  'who suppresses differences for all five absence cases ($locale, json=$json)',
  async ({ locale, json }) => {
    vi.stubEnv('LC_ALL', locale);
    vi.spyOn(discovery, 'findAgents').mockImplementation(ready);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const kind of [
      'no working file',
      'no main file',
      'neither file',
      'no main branch',
      'no git',
    ]) {
      const root = await product(kind !== 'no git');
      if (kind === 'no working file') await rm(join(root, 'plan/agents.md'));
      if (kind === 'no main file' || kind === 'neither file') {
        execFileSync('git', ['rm', 'plan/agents.md'], { cwd: root });
        execFileSync('git', ['commit', '-qm', 'remove settings'], { cwd: root });
        if (kind === 'no main file') {
          await mkdir(join(root, 'plan'), { recursive: true });
          await writeFile(join(root, 'plan/agents.md'), `${original}Staged file\n`);
          execFileSync('git', ['add', 'plan/agents.md'], { cwd: root });
        }
      }
      if (kind === 'no main branch') execFileSync('git', ['branch', '-m', 'other'], { cwd: root });
      if (kind === 'no git') vi.stubEnv('GIT_CEILING_DIRECTORIES', sandbox);
      log.mockClear();
      await who('coding', { json });
      expect.soft(process.exitCode, kind).toBe(0);
      if (json) {
        const result = JSON.parse(String(log.mock.calls[0]?.[0]));
        for (const key of ['agentsDiffer', 'notice', 'model_effort_from', 'work_level_from'])
          expect.soft(result, kind).not.toHaveProperty(key);
      } else {
        const text = log.mock.calls.flat().join('\n');
        expect
          .soft(text, kind)
          .not.toContain(locale === 'en' ? 'has changes that main' : 'tiene cambios que main');
      }
    }
  },
  30_000,
);

it('does not warn for a clean CRLF checkout', async () => {
  const root = await product();
  execFileSync('git', ['config', 'core.autocrlf', 'true'], { cwd: root });
  await writeFile(join(root, 'plan/agents.md'), original.replaceAll('\n', '\r\n'));
  expect(await whoResult('coding', root, ready)).not.toHaveProperty('agentsDiffer');
});

it('compares the whole file, including prose, but stays quiet for a removed working file', async () => {
  const root = await product();
  for (const text of [`${original}\nA new note.\n`, `${original}\n`, `${original}# A comment\n`]) {
    await writeFile(join(root, 'plan/agents.md'), text);
    expect(await whoResult('coding', root, ready)).toHaveProperty('agentsDiffer', true);
  }
  execFileSync('git', ['checkout', '--detach', '-q'], {
    cwd: root,
    stdio: 'pipe',
    windowsHide: true,
  });
  expect(await whoResult('coding', root, ready)).toHaveProperty('agentsDiffer', true);
  await rm(join(root, 'plan/agents.md'));
  expect(await whoResult('coding', root, ready)).not.toHaveProperty('agentsDiffer');
});

it('compares the product path when the product is in a repository subfolder', async () => {
  const root = await product();
  const nested = join(root, 'product');
  await mkdir(join(nested, 'plan'), { recursive: true });
  await writeFile(join(nested, 'plan/agents.md'), original);
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'nested product'], { cwd: root });
  await writeFile(join(root, 'plan/agents.md'), `${original}Outer change\n`);
  expect(await whoResult('coding', nested, ready)).not.toHaveProperty('agentsDiffer');
  await writeFile(join(nested, 'plan/agents.md'), `${original}Nested change\n`);
  expect(await whoResult('coding', nested, ready)).toHaveProperty('agentsDiffer', true);
});

it('MCP who describes model and effort', () => {
  vi.stubEnv('LC_ALL', 'en');
  expect(whoToolDescription()).toContain('model and effort');
});

it.each(['en', 'es'])(
  '%s distinguishes unset defaults, explicit Auto and fixed words',
  async (locale) => {
    const root = await product();
    vi.stubEnv('LC_ALL', locale);
    vi.spyOn(discovery, 'findAgents').mockImplementation(ready);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const defaultWords =
      locale === 'en' ? "the agent's default" : 'el valor predeterminado del agente';
    for (const choice of ['unset', 'auto', 'fixed']) {
      const text =
        choice === 'unset'
          ? original
              .replace('model: { coding: saved-model }\n', '')
              .replace('effort: { coding: high }\n', '')
          : choice === 'auto'
            ? original.replace('saved-model', 'auto').replace('coding: high', 'coding: auto')
            : original;
      await writeFile(join(root, 'plan/agents.md'), text);
      execFileSync('git', ['add', 'plan/agents.md'], {
        cwd: root,
        stdio: 'pipe',
        windowsHide: true,
      });
      execFileSync('git', ['commit', '--allow-empty', '-qm', 'choice'], {
        cwd: root,
        stdio: 'pipe',
        windowsHide: true,
      });
      log.mockClear();
      await who('coding', {});
      const words = log.mock.calls.flat().join('\n');
      expect(words.includes(defaultWords)).toBe(choice === 'unset');
      expect(words.includes('Auto')).toBe(choice === 'auto');
      expect(words.includes('saved-model')).toBe(choice === 'fixed');
    }
  },
);

it.each(['auto', 'AUTO', 'AuTo'])('reads %s as Auto for model and effort', (auto) => {
  const file = parseAgentsFile(
    original.replace('saved-model', auto).replace('coding: high', `coding: ${auto}`),
  );
  expect(file.model?.coding).toBe('auto');
  expect(file.effort?.coding).toBe('auto');
  expect(parseAgentsFile(original)).toMatchObject({
    model: { coding: 'saved-model' },
    effort: { coding: 'high' },
  });
});

it('the template explains and demonstrates model and effort without enabling them', async () => {
  const text = await readFile(
    new URL('../templates/product/plan/agents.md', import.meta.url),
    'utf8',
  );
  expect(text).toContain("the agent's default");
  expect(text).toContain('choose per started task');
  expect(text).toContain("Only main's committed");
  expect(text).toMatch(/^# model: \{ planning: sonnet-5\.5 \}$/m);
  expect(text).toMatch(/^# effort: \{ planning: high \}$/m);
  expect(parseAgentsFile(text)).toEqual({ default: 'claude', work: {}, level: 'guide' });
  const enabled = text.replace(/^# (model:|effort:)/gm, '$1');
  expect(parseAgentsFile(enabled)).toMatchObject({
    model: { planning: 'sonnet-5.5' },
    effort: { planning: 'high' },
  });
});
