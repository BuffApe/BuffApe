import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { noteStudioWrite } from './commands/ui/chat/acp-hold.ts';
import { openAcpTurn, studioRepo } from './commands/ui/chat/acp-launch.ts';
import { checkTurn } from './commands/ui/chat/turn-check.ts';
import { saveApprovalRecord } from './commands/ui/save-route.ts';
import { commit, product, setUp, tearDown } from './test/acp-engine-fixture.ts';

vi.mock('./commands/ui/save-commit.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/save-commit.ts')>()),
  // Every commit is refused, so each save puts its record back as it was.
  commitFiles: async () => ({ ok: false, detail: 'refused' }),
}));

beforeAll(setUp);
afterAll(tearDown);

const turnOf = (root: string) =>
  ({
    chat: { agent: 'copilot', work: 'design', messages: [] },
    tree: root,
    contained: false,
  }) as never;

it.each([
  ['absent', undefined],
  ['committed', '{"change":"C-001","versions":[]}\n'],
])(
  'a failed save during an ACP turn puts its record back as the studio’s own write (%s)',
  {
    timeout: 30_000,
  },
  async (_, before) => {
    const root = await product();
    const file = 'prototype/versions/C-001.json' as const;
    const path = join(root, file);
    if (before !== undefined) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, before);
      commit(root, 'the record');
    }
    const acp = await openAcpTurn(turnOf(root), root, await studioRepo(root), () => {});
    try {
      let wrote = false;
      const approve = () => {
        const text = '{"change":"C-001","versions":[],"approved":{"version":1}}\n';
        noteStudioWrite(path, text); // as versions.ts records its own write
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
        wrote = true;
        return text;
      };
      await expect(saveApprovalRecord(root, file, approve, 'Person')).rejects.toThrow('refused');
      expect(wrote).toBe(true);
      expect(existsSync(path) ? readFileSync(path, 'utf8') : undefined).toBe(before);
      expect(await checkTurn(acp.note, Promise.resolve())).toEqual({
        undone: [],
        changedOutside: [],
        refused: [],
        unfinished: [],
        failed: false,
      });
      expect(existsSync(path) ? readFileSync(path, 'utf8') : undefined).toBe(before);
    } finally {
      acp.close();
    }
  },
);

it('a failed save puts back what the check expected, never the agent’s forged record', {
  timeout: 30_000,
}, async () => {
  const root = await product();
  const file = 'prototype/versions/C-001.json' as const;
  const path = join(root, file);
  const committed = '{"change":"C-001","versions":[]}\n';
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, committed);
  commit(root, 'the record');
  const acp = await openAcpTurn(turnOf(root), root, await studioRepo(root), () => {});
  try {
    writeFileSync(path, '{"change":"C-001","versions":[],"approved":"forged"}\n'); // the agent
    const approve = () => {
      const text = '{"change":"C-001","versions":[],"approved":{"version":1}}\n';
      noteStudioWrite(path, text);
      writeFileSync(path, text);
      return text;
    };
    await expect(saveApprovalRecord(root, file, approve, 'Person')).rejects.toThrow('refused');
    expect(readFileSync(path, 'utf8')).toBe(committed);
    expect((await checkTurn(acp.note, Promise.resolve())).failed).toBe(false);
    expect(readFileSync(path, 'utf8')).toBe(committed);
  } finally {
    acp.close();
  }
});
