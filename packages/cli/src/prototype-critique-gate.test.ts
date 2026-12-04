import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { designState } from './commands/design/state.ts';
import { openP0s } from './commands/prototype/critique-gate.ts';
import { inferModel } from './commands/prototype/data-model.ts';
import { addPrototypeCommand } from './commands/prototype/index.ts';

const state = { root: '' };
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => state.root,
}));

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: state.root, encoding: 'utf8', stdio: 'pipe' }).trim();
const commit = () => {
  git('add', '.');
  git('commit', '-qm', 'fixture', '--allow-empty');
};

/** A critique in the report's shape, with these lines under Fix. */
const critique = (...fix: string[]) =>
  `# Critique · Notes · abc1234\n\n## Detail and craft · 6/10\n- The Fix list below says what must change\n\n## Fix\n${fix.join('\n')}\n\n## Quick wins\n- Tighten the gap\n`;

async function command(...args: string[]) {
  const chunks: string[] = [];
  const output = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  const program = new Command().exitOverride();
  addPrototypeCommand(program);
  try {
    await program.parseAsync(['prototype', ...args, '--json'], { from: 'user' });
  } finally {
    output.mockRestore();
  }
  const code = Number(process.exitCode ?? 0);
  process.exitCode = undefined;
  return { code, out: JSON.parse(chunks.join('')) };
}

/** The critique on file (if any) committed, then the snapshot of that commit. */
async function snapshotWith(critiqueText?: string) {
  if (critiqueText !== undefined) {
    await mkdir(join(state.root, 'design'), { recursive: true });
    await writeFile(join(state.root, 'design', 'critique.md'), critiqueText);
  }
  commit();
  const folder = git('rev-parse', '--short', 'HEAD');
  const dir = join(state.root, 'prototype', 'snapshots', folder);
  await mkdir(dir, { recursive: true });
  const design = (await designState(state.root))?.hash;
  const scenes = [{ key: 'home', screenshots: { neutral: 'home.png' } }];
  const report = { commit: folder, createdAt: new Date(0).toISOString(), dirty: false, design };
  await writeFile(
    join(dir, 'report.json'),
    `${JSON.stringify({ ...report, scenes, problems: [] })}\n`,
  );
  const model = inferModel({
    'prototype/data/notes.ts': { notes: [{ id: 'n1', title: 'Hello' }] },
  });
  await writeFile(join(dir, 'data.json'), `${JSON.stringify(model)}\n`);
  commit();
}

beforeEach(async () => {
  vi.stubEnv('LANG', 'en');
  vi.stubEnv('LC_ALL', 'en');
  state.root = await mkdtemp(join(tmpdir(), 'ape-critique-gate-'));
  git('init', '-q');
  git('config', 'user.email', 'person@example.test');
  git('config', 'user.name', 'Person');
  git('config', 'core.autocrlf', 'false');
  await mkdir(join(state.root, 'plan', 'changes'), { recursive: true });
  await writeFile(
    join(state.root, 'plan', 'changes', 'C-012-notes.md'),
    '---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  await mkdir(join(state.root, 'prototype', 'data'), { recursive: true });
  await writeFile(
    join(state.root, 'prototype', 'data', 'notes.ts'),
    "export const notes = [{id: 'n1', title: 'Hello'}];\n",
  );
  commit();
});

afterEach(async () => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(state.root, { recursive: true, force: true });
});

describe('the critique’s P0s', () => {
  it('reads open P0s as the approver does, not struck ones or P1s', () => {
    const text = critique(
      '- **P0** The save button sits under the fold at 390',
      '- ~~**P0** Cards lose their padding~~ fixed with space-4',
      '- **P1** Align the list’s titles',
      '* **P0**: The sheet overlaps the tab bar',
      '| Tabs | [P0] | Two tabs share a name |',
    );
    expect(openP0s(text)).toEqual([
      '- **P0** The save button sits under the fold at 390',
      '* **P0**: The sheet overlaps the tab bar',
      '| Tabs | [P0] | Two tabs share a name |',
    ]);
    expect(openP0s(text.replaceAll('\n', '\r\n'))).toHaveLength(3);
  });

  it('refuses a version while the critique on file lists an open P0, naming it', async () => {
    await snapshotWith(
      critique('- **P0** The save button sits under the fold at 390', '- **P1** Align titles'),
    );
    const refused = await command('version', 'C-012', '--why', 'First draft');
    expect(refused).toMatchObject({ code: 1, out: { ok: false } });
    expect(refused.out.error).toContain('design/critique.md');
    expect(refused.out.error).toContain('The save button sits under the fold at 390');
    expect((await command('versions', 'C-012')).out.changes).toMatchObject([{ versions: [] }]);
  });

  it('records once the P0 is struck through, with nothing to report', async () => {
    await snapshotWith(
      critique('- ~~**P0** The save button sits under the fold~~ moved up', '- **P1** Align'),
    );
    const recorded = await command('version', 'C-012', '--why', 'First draft');
    expect(recorded).toMatchObject({ code: 0, out: { ok: true, record: { change: 'C-012' } } });
    expect(recorded.out.note).toBeUndefined();
  });

  it('records with no critique on file, and says so', async () => {
    await snapshotWith();
    const recorded = await command('version', 'C-012', '--why', 'First draft');
    expect(recorded).toMatchObject({ code: 0, out: { ok: true, record: { change: 'C-012' } } });
    expect(recorded.out.note).toMatch(/^No critique on file \(design\/critique\.md\)/);
  });
});
