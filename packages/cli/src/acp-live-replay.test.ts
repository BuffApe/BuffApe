/**
 * Replays every live-lane fixture (`test/fixtures/acp-live/<agent>/`) through the bridge with the
 * replay agent, and checks the outcome its `summary.json` records: the bridge line kinds, the
 * permissions answered, and each turn's end. The fake agent's fixture keeps this from being empty.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { TurnSummary } from '../scripts/live-acp/lane.ts';
import { unscrub } from '../scripts/live-acp/scrub.ts';
import { fakeAgent } from '../scripts/live-acp/toy.ts';
import { runTurn, toyAnswerer } from '../scripts/live-acp/turn.ts';
import { schemaProblems } from './test/acp-schemas.ts';
import { replay } from './test/acp-turn-helper.ts';

const FIXTURES = fileURLToPath(new URL('./test/fixtures/acp-live', import.meta.url));
const agents = readdirSync(FIXTURES, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

interface Summary {
  agent: string;
  permissions: { turn: number; tool: string; allow: boolean }[];
  turns: TurnSummary[];
}

const folders: string[] = [];
const folder = (name: string) => {
  const made = mkdtempSync(join(tmpdir(), `acp-live-${name}-`));
  folders.push(made);
  return made;
};
afterAll(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

it('has the fake agent fixture at least', () => {
  expect(agents).toContain('fake');
});

describe.each(agents)('the %s fixture', (agent) => {
  const summary = JSON.parse(
    readFileSync(join(FIXTURES, agent, 'summary.json'), 'utf8'),
  ) as Summary;
  const played = summary.turns.filter(
    (turn) => turn.end !== null && existsSync(join(FIXTURES, agent, `turn-${turn.turn}.jsonl`)),
  );

  it.each(played.map((turn) => [turn.turn, turn] as const))(
    'replays turn %i to the same end',
    async (_number, turn) => {
      const cwd = folder(`${agent}-${turn.turn}`);
      writeFileSync(join(cwd, 'hello.txt'), 'Hello');
      const source = readFileSync(join(FIXTURES, agent, `turn-${turn.turn}.jsonl`), 'utf8');
      const played = join(folder('played'), 'turn.jsonl');
      writeFileSync(played, unscrub(source, cwd));
      const record = join(folder('record'), 'record.jsonl');
      const base = fakeAgent(cwd).spec;
      const outcome = await runTurn({
        spec: {
          ...base,
          agent: summary.agent,
          args: [replay, played],
          session: turn.from,
          record,
        },
        prompt: 'Replayed',
        answer: toyAnswerer(cwd),
        ...(turn.turn === 3 ? { stopAtUpdate: true } : {}),
        grace: 300,
      });
      expect(outcome.end).toBe(turn.end);
      expect(outcome.kinds).toEqual(turn.kinds);
      const answered = outcome.answered.map(({ tool, allow }) => ({ tool, allow }));
      const recorded = summary.permissions
        .filter((call) => call.turn === turn.turn)
        .map(({ tool, allow }) => ({ tool, allow }));
      expect(answered).toEqual(recorded);
      expect(outcome.left).toEqual([]);
      expect(schemaProblems(record)).toEqual([]);
    },
    30_000,
  );

  it('answered at least one permission when its first turn passed', () => {
    if (summary.turns[0]?.result !== 'pass') return;
    expect(summary.permissions.some((call) => call.turn === 1 && call.allow)).toBe(true);
  });
});
