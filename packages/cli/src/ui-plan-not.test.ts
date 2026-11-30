import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readPlan } from './commands/ui/plan-files.ts';
import { parseNotThis, readNotThis } from './commands/ui/plan-not.ts';

const roots: string[] = [];
async function product(file?: string | Buffer) {
  const root = await mkdtemp(join(tmpdir(), 'ape-not-this-'));
  roots.push(root);
  await mkdir(join(root, 'plan'));
  if (file !== undefined) await writeFile(join(root, 'plan/not-this.md'), file);
  return root;
}
afterAll(() => Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))));

describe('parseNotThis', () => {
  it('takes "-" and "*" bullets, trimmed, and nothing else', () => {
    expect(parseNotThis('# Title\nwords\n- No ads \n  * Never sell data\n-\n+ plus\n\n')).toEqual([
      'No ads',
      'Never sell data',
    ]);
  });

  it('strips comments, whole and unfinished, and reads CRLF', () => {
    expect(parseNotThis('<!-- - No ads -->\r\n- Real\r\n<!--\n- hidden\n-->\n- Last\r\n')).toEqual([
      'Real',
      'Last',
    ]);
    expect(parseNotThis('- Kept\n<!-- - unfinished')).toEqual(['Kept']);
  });

  it('keeps 50 lines of 300 characters at most', () => {
    const lines = parseNotThis(
      `${Array.from({ length: 51 }, (_, i) => `- ${i}`).join('\n')}\n- ${'x'.repeat(400)}`,
    );
    expect(lines).toHaveLength(50);
    expect(lines.at(-1)).toBe('49');
    expect(parseNotThis(`- ${'x'.repeat(400)}`)[0]).toHaveLength(300);
  });
});

describe('readNotThis', () => {
  it('reads the list; an empty list is [], not null', async () => {
    expect(await readNotThis(await product('# T\n- No ads\n'))).toEqual(['No ads']);
    expect(await readNotThis(await product('# T\n<!-- - No ads -->\n'))).toEqual([]);
  });

  it('is null for a missing, oversized or unfinished-comment file', async () => {
    expect(await readNotThis(await product())).toBeNull();
    expect(await readNotThis(await product(`- ${'x'.repeat(70_000)}`))).toBeNull();
    expect(await readNotThis(await product('- a\n<!-- never closed'))).toBeNull();
  });

  it('is null for a symlinked file', async (context) => {
    const root = await product();
    const outside = join(await mkdtemp(join(tmpdir(), 'ape-not-this-out-')), 'x.md');
    roots.push(join(outside, '..'));
    await writeFile(outside, '- PRIVATE');
    try {
      await symlink(outside, join(root, 'plan/not-this.md'), 'file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return context.skip();
      throw error;
    }
    expect(await readNotThis(root)).toBeNull();
  });

  it('is in the plan facts, null without the file', async () => {
    expect((await readPlan(await product('- No ads\n'))).notThis).toEqual(['No ads']);
    expect((await readPlan(await product())).notThis).toBeNull();
  });
});
