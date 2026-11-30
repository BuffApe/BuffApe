import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  descriptionOf,
  LIST_END,
  LIST_START,
  setSkillsBlock,
  skillsBlock,
  writeSkillsList,
} from './commands/skills-list.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A product folder holding these files. */
function product(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-skills-list-'));
  dirs.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

const skill = (description: string) => `---\nname: x\ndescription: ${description}\n---\n\nSteps.\n`;
const read = (root: string, file = 'AGENTS.md') => readFileSync(join(root, file), 'utf8');

describe('a skill description', () => {
  it('is read quoted, plain or folded, and is empty when there is none', () => {
    expect(descriptionOf(skill('"Add a route: with \\"quotes\\"."'))).toBe(
      'Add a route: with "quotes".',
    );
    expect(descriptionOf(skill("'It''s plain'"))).toBe("It's plain");
    expect(descriptionOf(skill('Just words'))).toBe('Just words');
    expect(descriptionOf('---\nname: x\ndescription: >\n  folded over\n  two lines\n---\n')).toBe(
      'folded over two lines',
    );
    expect(descriptionOf('---\nname: x\ndescription: "broken\n---\n')).toBe('"broken');
    expect(descriptionOf('---\nname: x\n---\n')).toBe('');
    expect(descriptionOf('no front matter')).toBe('');
    expect(descriptionOf(skill('"a"').replaceAll('\n', '\r\n'))).toBe('a');
  });
});

describe('the skills block', () => {
  const block = skillsBlock([
    { name: 'ape-a', description: 'Does a.' },
    { name: 'ape-b', description: '' },
  ]);

  it('lists each skill with when to use it and its path, between the markers', () => {
    expect(block.startsWith(`${LIST_START}\n## Skills\n`)).toBe(true);
    expect(block.endsWith(`\n${LIST_END}`)).toBe(true);
    expect(block).toContain('- `ape-a`: Does a. (`.claude/skills/ape-a/SKILL.md`)');
    expect(block).toContain('- `ape-b`: (`.claude/skills/ape-b/SKILL.md`)');
  });

  it('is added at the end of an AGENTS.md without one, and made new when there is none', () => {
    expect(setSkillsBlock('# Rules\n\nBe good.\n', block)).toBe(
      `# Rules\n\nBe good.\n\n${block}\n`,
    );
    expect(setSkillsBlock(null, block)).toBe(`${block}\n`);
  });

  it('replaces the old block in place and keeps the rest, including its line ends', () => {
    const old = `# Rules\n\n${LIST_START}\nold\n${LIST_END}\n\n## Ours\n\n- \`our-deploy\`: ours.\n`;
    expect(setSkillsBlock(old, block)).toBe(
      `# Rules\n\n${block}\n\n## Ours\n\n- \`our-deploy\`: ours.\n`,
    );
    const windows = old.replaceAll('\n', '\r\n');
    const after = setSkillsBlock(windows, block);
    expect(after).toBe(setSkillsBlock(old, block).replaceAll('\n', '\r\n'));
    expect(after.replaceAll('\r\n', '')).not.toContain('\n');
  });
});

describe('writing the skills list', () => {
  const files = {
    '.claude/skills/ape-b/SKILL.md': skill('"Does b."'),
    '.claude/skills/ape-a/SKILL.md': skill('"Does a."'),
    '.claude/skills/our-deploy/SKILL.md': skill('"Ours."'),
    '.claude/skills/ape-empty/notes.md': 'a folder with no SKILL.md',
  };

  it("lists BuffCore's skills by name, never the product's own or a folder without a SKILL.md", async () => {
    const root = product({ ...files, 'AGENTS.md': '# Rules\n' });
    expect(await writeSkillsList(root)).toBe('added');
    const text = read(root);
    expect(text).toContain('- `ape-a`: Does a. (`.claude/skills/ape-a/SKILL.md`)');
    expect(text.indexOf('`ape-a`')).toBeLessThan(text.indexOf('`ape-b`'));
    expect(text).not.toContain('our-deploy');
    expect(text).not.toContain('ape-empty');
    expect(text.startsWith('# Rules\n')).toBe(true);
  });

  it('says changed when a description moved, same when nothing did, and leaves the rest of the file', async () => {
    const root = product({ ...files, 'AGENTS.md': '# Rules\n' });
    await writeSkillsList(root);
    writeFileSync(join(root, 'AGENTS.md'), `${read(root)}\n- \`our-deploy\`: Ours.\n`);
    expect(await writeSkillsList(root)).toBe('same');
    writeFileSync(join(root, '.claude/skills/ape-a/SKILL.md'), skill('"Does more."'));
    expect(await writeSkillsList(root)).toBe('changed');
    expect(read(root)).toContain('Does more.');
    expect(read(root).endsWith('\n- `our-deploy`: Ours.\n')).toBe(true);
  });

  it('makes an AGENTS.md when the product has none', async () => {
    const root = product(files);
    expect(await writeSkillsList(root)).toBe('added');
    expect(read(root)).toContain('`.claude/skills/ape-b/SKILL.md`');
  });
});
