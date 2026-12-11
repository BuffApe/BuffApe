/**
 * The live lane for ACP agents, opt-in: `node packages/cli/scripts/live-acp/run.ts <agent-id>
 * [--fake] [--out <folder>]`. It refuses to start without `APE_ALLOW_LIVE_AGENT=1`, except with
 * `--fake` (the fake agent, for hermetic tests). It runs the lane's three turns on a throwaway toy
 * project through the studio's bridge, prints a short report, and keeps each turn's scrubbed
 * record and a `summary.json` under `<out>/<agent-id>/` (default: the replay test's fixtures),
 * unless the secret rules flag anything. Exit code 0 when every turn passed. Output is for
 * maintainers, so it has no catalog. See README.md.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLane } from './lane.ts';
import { saveFixtures } from './save.ts';
import { placesNow, scrubber, scrubRecord } from './scrub.ts';
import { fakeAgent, type LaneAgent, makeToy, rowAgent, versionOf } from './toy.ts';

const DEFAULT_OUT = fileURLToPath(new URL('../../src/test/fixtures/acp-live', import.meta.url));
const DEFAULT_CAP = 300_000;
const say = (text: string) => process.stdout.write(`${text}\n`);

function options(argv: string[]) {
  const fake = argv.includes('--fake');
  const at = argv.indexOf('--out');
  const out = at >= 0 ? argv[at + 1] : DEFAULT_OUT;
  const id = argv.find((arg, index) => !arg.startsWith('--') && (at < 0 || index !== at + 1));
  return { fake, out, id: fake ? (id ?? 'fake') : id };
}

const readOr = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
};

async function main(): Promise<number> {
  const { fake, out, id } = options(process.argv.slice(2));
  if (!id || !out) {
    say('Usage: node packages/cli/scripts/live-acp/run.ts <agent-id> [--fake] [--out <folder>]');
    return 2;
  }
  if (fake && id !== 'fake') {
    say('--fake runs the fake agent only: leave out the agent id, or give "fake".');
    return 2;
  }
  if (!fake && process.env.APE_ALLOW_LIVE_AGENT !== '1') {
    say(
      'Refused: a live agent run needs APE_ALLOW_LIVE_AGENT=1 (it runs a real agent and costs tokens).',
    );
    return 2;
  }
  const cap = Number(process.env.APE_LIVE_TOKEN_CAP ?? DEFAULT_CAP);
  const tokenCap = Number.isFinite(cap) && cap > 0 ? cap : DEFAULT_CAP;
  const toy = makeToy();
  const records = mkdtempSync(join(tmpdir(), 'ape-live-records-'));
  try {
    let agent: LaneAgent;
    try {
      agent = fake ? fakeAgent(toy, process.env.APE_LIVE_FAKE_PLANT ?? '') : rowAgent(id, toy);
    } catch (error) {
      say(`Cannot start ${id}: ${(error as Error).message}`);
      return 2;
    }
    const version = await versionOf(agent);
    const run = await runLane(agent, records, tokenCap);
    const passed = run.turns.every((turn) => turn.result === 'pass');
    const places = placesNow(toy);
    const summary = scrubber(places).value({
      agent: id,
      version,
      passed,
      tokenCap,
      capped: run.capped,
      usage: run.usage,
      events: [...new Set(run.turns.flatMap((turn) => turn.kinds))].sort(),
      permissions: run.permissions,
      turns: run.turns,
    }) as Record<string, unknown>;
    const files: Record<string, string> = {};
    for (const turn of run.turns) {
      const raw = readOr(join(records, `turn-${turn.turn}.jsonl`));
      if (raw) files[`turn-${turn.turn}.jsonl`] = scrubRecord(raw, places);
    }
    files['summary.json'] = `${JSON.stringify(summary, null, 2)}\n`;
    const { saved, hits } = saveFixtures(out, id, files);
    report(summary, run, saved, hits);
    return passed && saved ? 0 : 1;
  } finally {
    rmSync(records, { recursive: true, force: true });
    rmSync(toy, { recursive: true, force: true });
  }
}

function report(
  summary: Record<string, unknown>,
  run: Awaited<ReturnType<typeof runLane>>,
  saved: string | null,
  hits: string[],
) {
  say(`Agent: ${summary.agent} (${summary.version ?? 'version unknown'})`);
  say(`Events: ${(summary.events as string[]).join(', ') || 'none'}`);
  for (const call of run.permissions)
    say(
      `Permission, turn ${call.turn}: ${call.tool} -> ${call.allow ? 'allowed once' : 'rejected once'}`,
    );
  for (const turn of run.turns)
    say(
      `Turn ${turn.turn}: ${turn.result} (end ${turn.end ?? '-'}${turn.opened ? `, session ${turn.opened}` : ''}${turn.why ? `; ${turn.why}` : ''})`,
    );
  say(
    `Usage reported: ${run.usage ? JSON.stringify(run.usage) : 'none'}${run.capped ? ` (stopped at the token cap ${summary.tokenCap})` : ''}`,
  );
  if (saved) say(`Saved: ${saved}`);
  else
    say(`Saved nothing: the secret rules flagged ${hits.length} hit(s):\n  ${hits.join('\n  ')}`);
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    say(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
