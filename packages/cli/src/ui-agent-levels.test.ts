import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { type Chat, LEVELS, WORK } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as settings from './commands/agents-file.ts';
import { autoProtection } from './commands/ui/autopilot-protection.ts';
import { codexFilesystem } from './commands/ui/chat/codex-permissions.ts';
import { claudeDenied, claudeRules } from './commands/ui/chat/permissions.ts';
import { en } from './commands/ui/chat/prompt.en.ts';
import { es } from './commands/ui/chat/prompt.es.ts';
import { composePrompt } from './commands/ui/chat/prompt.ts';
import { turnChoices } from './commands/ui/chat/turn-input.ts';
import { releaseApproval, releaseHolds } from './commands/ui/release-approval.ts';

const sandbox = resolve('.ape/u19-levels');
mkdirSync(sandbox, { recursive: true });
const git = (root: string, args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const front = (level: string) => `---\ndefault: claude\nwork: {}\nlevel: ${level}\n---\n`;
function repository(level?: string) {
  const root = mkdtempSync(join(sandbox, 'product-'));
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'user.email', 'person@example.test']);
  git(root, ['config', 'user.name', 'Person']);
  git(root, ['config', 'core.hooksPath', '.no-hooks']);
  mkdirSync(join(root, 'plan'));
  writeFileSync(join(root, 'readme.txt'), 'fixture\n');
  if (level) writeFileSync(join(root, 'plan/agents.md'), front(level));
  git(root, ['add', '.']);
  git(root, ['commit', '-qm', 'fixture']);
  return root;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

describe('authority comes from main', () => {
  it.each([
    ['model', 'sonnet-5-5'],
    ['effort', 'high'],
  ] as const)(
    'a coding worktree cannot give itself a %s override',
    async (field, value) => {
      const root = repository('auto');
      const tree = join(sandbox, `coding-${field}`);
      git(root, ['worktree', 'add', '-qb', `change/C-001-${field}`, tree]);
      const text = front('auto').replace('level:', `${field}: { coding: ${value} }\nlevel:`);
      const choice = async (checkout = root) =>
        settings.agentFor('coding', (await turnChoices(checkout, async () => [])).settings, []);
      writeFileSync(join(tree, 'plan/agents.md'), text);
      expect(await choice()).toHaveProperty(field, 'auto');
      git(tree, ['add', '.']);
      git(tree, ['commit', '-qm', 'attempted override']);
      expect(await choice()).toHaveProperty(field, 'auto');
      expect(await choice(tree)).toHaveProperty(field, 'auto');
      const before = git(root, ['rev-parse', 'main']);
      await expect(autoProtection(root, ['plan/agents.md'])).rejects.toThrow(/protected paths/);
      expect(git(root, ['rev-parse', 'main'])).toBe(before);
      // The person's settings save commits the file on main, through the existing guard.
      writeFileSync(join(root, 'plan/agents.md'), text);
      expect(await choice()).toHaveProperty(field, 'auto');
      git(root, ['add', '.']);
      git(root, ['commit', '-qm', 'person chooses override']);
      expect(await choice()).toHaveProperty(field, value);
    },
    30_000,
  );

  it("ignores a Git replacement of main's agents file for model and effort", async () => {
    const root = repository('auto');
    const text = front('auto').replace(
      'work: {}',
      'work: {}\nmodel: { coding: main-model }\neffort: { coding: high }',
    );
    writeFileSync(join(root, 'plan/agents.md'), text);
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'person chooses overrides']);
    const original = git(root, ['rev-parse', 'refs/heads/main:plan/agents.md']);
    writeFileSync(
      join(root, 'replacement.md'),
      text.replace('main-model', 'replaced-model').replace('coding: high', 'coding: low'),
    );
    const replacement = git(root, ['hash-object', '-w', 'replacement.md']);
    git(root, ['replace', original, replacement]);
    expect(git(root, ['show', 'refs/heads/main:./plan/agents.md'])).toContain('replaced-model');
    expect((await turnChoices(root, async () => [])).settings).toMatchObject({
      model: { coding: 'main-model' },
      effort: { coding: 'high' },
    });
  }, 30_000);

  it.each([
    ['model', '"private model"'],
    ['effort', 'private-effort'],
  ] as const)(
    'a damaged %s reads as guide without leaking YAML values',
    async (field, value) => {
      const root = repository('auto');
      const text = front('auto').replace('level:', `${field}: { coding: ${value} }\nlevel:`);
      writeFileSync(join(root, 'plan/agents.md'), text);
      await expect(settings.readAgentsFile(root)).rejects.toThrow(/^agents_file_invalid$/);
      git(root, ['add', '.']);
      git(root, ['commit', '-qm', 'damaged settings']);
      expect(settings.committedLevel(root)).toBe('guide');
      expect(await settings.agentLevels(root)).toMatchObject({
        committed: 'guide',
        effective: 'guide',
      });
    },
    30_000,
  );

  it('a strict read rejects when Git cannot run, and answers guide for settings that are missing', async () => {
    const gone = join(sandbox, 'no-such-folder');
    await expect(settings.agentLevels(gone, false, true)).rejects.toThrow('levels_unread');
    // The CLI's other callers keep the safe fallback.
    expect(await settings.agentLevels(gone)).toMatchObject({
      committed: 'guide',
      effective: 'guide',
    });
    expect(await settings.agentLevels(repository(), false, true)).toMatchObject({
      committed: 'guide',
      effective: 'guide',
    });
  }, 30_000);

  it.each(LEVELS)('reads main’s committed %s level', (level) => {
    const root = repository(level);
    writeFileSync(join(root, 'plan/agents.md'), front(level === 'auto' ? 'lead' : 'auto'));
    expect(settings.committedLevel(root)).toBe(level);
  });

  it('ignores a worktree’s committed escalation', () => {
    const root = repository('guide');
    const tree = join(sandbox, 'coding-tree');
    git(root, ['worktree', 'add', '-qb', 'change/C-001-level', tree]);
    writeFileSync(join(tree, 'plan/agents.md'), front('auto'));
    git(tree, ['add', '.']);
    git(tree, ['commit', '-qm', 'attempted escalation']);
    expect(settings.committedLevel(tree)).toBe('guide');
  });

  it.each([undefined, 'unknown', '[damaged'])('asks the person for %s settings', (level) => {
    const root = repository(level);
    writeFileSync(join(root, 'plan/agents.md'), front('auto'));
    expect(settings.committedLevel(root)).toBe('guide');
  });

  it('asks the person when main or Git cannot be read', () => {
    const root = repository('auto');
    git(root, ['branch', '-m', 'other']);
    expect(settings.committedLevel(root)).toBe('guide');
    expect(settings.committedLevel(join(sandbox, 'absent'))).toBe('guide');
  });
});

describe.each(['en', 'es'] as const)('the %s level instructions', (locale) => {
  it.each(LEVELS)('gives %s its own words and preserves the human boundary', (level) => {
    vi.stubEnv('LC_ALL', locale);
    vi.spyOn(settings, 'effectiveLevel').mockReturnValue(level);
    const chat = { agent: 'claude', work: 'loop', page: 'brief', messages: [] } as unknown as Chat;
    const prompt = composePrompt(chat, sandbox);
    const catalog = locale === 'en' ? en : es;
    expect(prompt).toContain(catalog[`chat.level.${level}`]);
    expect(prompt).toContain(catalog['chat.boundaries']);
    for (const other of LEVELS.filter((candidate) => candidate !== level))
      expect(prompt).not.toContain(catalog[`chat.level.${other}`]);
  });
});

describe.each([...WORK, 'loop'] as const)('the %s turn cannot raise its level', (work) => {
  it('denies Claude edits and allows commits only for change-worktree work', () => {
    expect(claudeDenied(work)).toContain('Edit(//**/plan/agents.md)');
    expect(claudeDenied(work)).toContain('Edit(plan/agents.md)');
    expect(claudeDenied(work)).toContain('Edit(plan/places.json)');
    expect(claudeDenied(work)).toContain('Edit(//**/plan/places.json)');
    expect(claudeRules(work).some((rule) => rule.includes('git commit'))).toBe(
      ['coding', 'tests', 'fixes'].includes(work),
    );
  });

  it('makes the worktree and product settings read-only in Codex’s own form', () => {
    const root = repository('guide');
    const rules = codexFilesystem(work, sandbox, root).join();
    for (const base of [sandbox, root]) {
      expect(rules).toContain(`${JSON.stringify(join(base, 'plan/agents.md'))}="read"`);
      expect(rules).toContain(`${JSON.stringify(join(base, 'plan/places.json'))}="read"`);
    }
  });
});

it('refuses an agent-marked release instead of re-signing it as the person', () => {
  const root = repository('auto');
  const commit = git(root, ['rev-parse', 'HEAD']);
  const record = {
    kind: 'release',
    signatures: [
      {
        by: 'person@example.test',
        at: new Date().toISOString(),
        commit,
        fingerprint: commit,
        agent: 'codex',
      },
    ],
  };
  const file = join(root, '.git/ape-release-approval.json');
  const original = `${JSON.stringify(record)}\n`;
  writeFileSync(file, original);
  expect(releaseHolds(root)).toBe(false);
  expect(releaseApproval(root).status).toBe(409);
  expect(readFileSync(file, 'utf8')).toBe(original);
});
