import type { PermissionOption, ToolCallUpdate } from '@agentclientprotocol/sdk';
import { afterAll, describe, expect, it } from 'vitest';
import type { PermissionAnswer } from './commands/ui/chat/permission-channel.ts';
import { cleanUp, marker, turn } from './test/acp-turn-helper.ts';

afterAll(cleanUp);

/**
 * The fake agent writes its marker file only for a `selected` outcome whose option is
 * `allow_once`. Every case here must leave it unwritten; the first proves the marker works.
 */
const allow = async (): Promise<PermissionAnswer> => ({ allow: true });
const never = () => new Promise<PermissionAnswer>(() => undefined);

function policy(toolCall: ToolCallUpdate, options?: PermissionOption[]) {
  return { 'policy.json': JSON.stringify({ toolCall, ...(options ? { options } : {}) }) };
}
const editing = (path: string): ToolCallUpdate => ({
  toolCallId: 'p',
  title: 'Edit notes.txt',
  kind: 'edit',
  rawInput: { path },
});

describe('only allow once writes the marker', { timeout: 60_000 }, () => {
  it('writes it on an allow (the control)', async () => {
    const { cwd } = await turn({
      scenario: 'policy',
      files: policy(editing('notes.txt')),
      answer: allow,
    });
    expect(marker(cwd)).toBe(true);
  });

  it('not on a rejection', async () => {
    const { cwd } = await turn({
      scenario: 'policy',
      files: policy(editing('notes.txt')),
      answer: async () => ({ allow: false }),
    });
    expect(marker(cwd)).toBe(false);
  });

  it('not when the turn stops (cancelled)', async () => {
    const { cwd, entries } = await turn({
      scenario: 'policy',
      files: policy(editing('notes.txt')),
      answer: never,
      stopOnCall: true,
    });
    expect(marker(cwd)).toBe(false);
    expect(entries).toContainEqual(
      expect.objectContaining({ decision: expect.objectContaining({ outcome: 'cancelled' }) }),
    );
  });

  it('not for an option kind it does not know, or ids two kinds share', async () => {
    const unknown = await turn({
      scenario: 'policy',
      files: policy(editing('notes.txt'), [
        { optionId: 'ok', name: 'OK', kind: 'allow' as never },
        { optionId: 'no', name: 'No', kind: 'reject_once' },
      ]),
      answer: allow,
      offSchema: true,
    });
    expect(marker(unknown.cwd)).toBe(false);
    const dupes = await turn({ scenario: 'dupes', answer: allow });
    expect(marker(dupes.cwd)).toBe(false);
  });

  it('not when the studio never answers in time', async () => {
    const { cwd } = await turn({
      scenario: 'policy',
      files: policy(editing('notes.txt')),
      answer: never,
      answerTimeout: 300,
    });
    expect(marker(cwd)).toBe(false);
  });

  it('not for a question or a mode change the studio leaves unanswered', async () => {
    for (const scenario of ['question', 'switchmode']) {
      const { cwd, calls } = await turn({ scenario, answer: never, answerTimeout: 300 });
      expect(marker(cwd)).toBe(false);
      expect(calls[0]?.tool).toBe(scenario === 'question' ? 'question' : 'mode');
    }
  });

  it('not for a hidden path in any spelling this system reads as it, and the studio is never asked', async () => {
    // The turn checks by this system's rules (check.ts): either slash everywhere; Windows folds
    // case, streams, trailing dots and spaces; macOS folds case; on Linux those are other files,
    // by design, asked about like any other. acp-paths.test.ts covers each rule on every platform.
    const everywhere = ['.env', 'secrets/k', 'app\\.env'];
    const spellings = ['.ENV', '.env::$DATA', '.env.', '.env ', 'Secrets/k'];
    const same: Partial<Record<NodeJS.Platform, string[]>> = {
      win32: spellings,
      darwin: ['.ENV', 'Secrets/k'],
    };
    const hiddenHere = [...everywhere, ...(same[process.platform] ?? [])];
    for (const path of [...everywhere, ...spellings]) {
      const { cwd, calls } = await turn({
        scenario: 'policy',
        files: policy(editing(path)),
        answer: allow,
      });
      const hidden = hiddenHere.includes(path);
      expect(marker(cwd), path).toBe(!hidden);
      expect(calls, path).toHaveLength(hidden ? 0 : 1);
    }
  });

  it('not for a file: link to a hidden or outside file', async () => {
    for (const link of ['<cwdurl>/.env', '<cwdurl>/../elsewhere.txt']) {
      const { cwd, calls } = await turn({
        scenario: 'policy',
        files: policy(editing(link)),
        answer: allow,
      });
      expect(marker(cwd), link).toBe(false);
      expect(calls).toEqual([]);
    }
  });

  it('not for a hidden path named only in a diff or a move target', async () => {
    const diff = { type: 'diff', path: '.env', oldText: null, newText: 'x' };
    const cases = [
      policy({ toolCallId: 'p', kind: 'edit', content: [diff] } as ToolCallUpdate),
      policy({ toolCallId: 'p', kind: 'move', rawInput: { from: 'a.txt', to: '.env' } }),
      {
        'policy.json': JSON.stringify({
          before: { toolCallId: 'p', title: 'Edit', kind: 'edit', content: [diff] },
          toolCall: { toolCallId: 'p' },
        }),
      },
    ];
    for (const files of cases) {
      const { cwd, calls } = await turn({ scenario: 'policy', files, answer: allow });
      expect(marker(cwd), files['policy.json']).toBe(false);
      expect(calls).toEqual([]);
    }
  });
});
