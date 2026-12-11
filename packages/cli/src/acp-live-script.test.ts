/**
 * The live lane's script end to end with the fake agent (`--fake`), writing to a temp `--out`:
 * the three turns, the refusal without `APE_ALLOW_LIVE_AGENT`, the token cap, the scrubber and the
 * secret check that saves nothing. Never a real agent.
 */
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { judge } from '../scripts/live-acp/lane.ts';
import { secretHits } from '../scripts/live-acp/save.ts';
import { placesNow, scrubber, shortPath, unscrub } from '../scripts/live-acp/scrub.ts';
import { makeToy } from '../scripts/live-acp/toy.ts';
import type { TurnOutcome } from '../scripts/live-acp/turn.ts';

const SCRIPT = fileURLToPath(new URL('../scripts/live-acp/run.ts', import.meta.url));
const folders: string[] = [];
const outFolder = () => {
  const made = mkdtempSync(join(tmpdir(), 'acp-live-out-'));
  folders.push(made);
  return made;
};
afterAll(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

function lane(args: string[], extra: NodeJS.ProcessEnv = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  if (!('APE_ALLOW_LIVE_AGENT' in extra)) delete env.APE_ALLOW_LIVE_AGENT;
  return new Promise<{ code: number; output: string }>((done) => {
    execFile(process.execPath, [SCRIPT, ...args], { env, timeout: 60_000 }, (error, stdout) =>
      done({ code: error ? Number(error.code ?? 1) : 0, output: String(stdout) }),
    );
  });
}

const summaryOf = (out: string) =>
  JSON.parse(readFileSync(join(out, 'fake', 'summary.json'), 'utf8')) as {
    passed: boolean;
    capped: boolean;
    version: string;
    permissions: { turn: number; tool: string; allow: boolean }[];
    turns: {
      turn: number;
      result: string;
      end: string | null;
      opened: string | null;
      why?: string;
    }[];
  };

const allText = (folder: string) =>
  readdirSync(folder)
    .map((name) => readFileSync(join(folder, name), 'utf8'))
    .join('\n');

describe('the live lane script', () => {
  it('runs the three turns with the fake agent and keeps them as fixtures', async () => {
    const out = outFolder();
    const { code, output } = await lane(['--fake', '--out', out]);
    expect(code).toBe(0);
    expect(output).toContain('Turn 3: pass');
    const summary = summaryOf(out);
    expect(summary.passed).toBe(true);
    expect(summary.version).toBe('fake-acp 1.0.0');
    expect(summary.turns.map((turn) => [turn.result, turn.end, turn.opened])).toEqual([
      ['pass', 'done', 'new'],
      ['pass', 'done', 'resumed'],
      ['pass', 'cancelled', 'resumed'],
    ]);
    expect(summary.permissions).toMatchObject([{ turn: 1, tool: 'Edit', allow: true }]);
    expect(readdirSync(join(out, 'fake')).sort()).toEqual([
      'summary.json',
      'turn-1.jsonl',
      'turn-2.jsonl',
      'turn-3.jsonl',
    ]);
  }, 60_000);

  it('refuses a live agent without APE_ALLOW_LIVE_AGENT', async () => {
    const out = outFolder();
    const { code, output } = await lane(['claude', '--out', out]);
    expect(code).toBe(2);
    expect(output).toContain('APE_ALLOW_LIVE_AGENT=1');
    expect(readdirSync(out)).toEqual([]);
  }, 60_000);

  it('stops the run once the reported tokens pass the cap', async () => {
    const out = outFolder();
    const { code, output } = await lane(['--fake', '--out', out], { APE_LIVE_TOKEN_CAP: '1000' });
    expect(code).toBe(1);
    expect(output).toContain('stopped at the token cap 1000');
    const summary = summaryOf(out);
    expect(summary.capped).toBe(true);
    expect(summary.turns.map((turn) => [turn.result, turn.why])).toEqual([
      ['fail', 'token cap'],
      ['skipped', 'token cap'],
      ['skipped', 'token cap'],
    ]);
  }, 60_000);

  it('scrubs a planted email, home folder and token from what it keeps', async () => {
    const out = outFolder();
    const { code } = await lane(['--fake', '--out', out], { APE_LIVE_FAKE_PLANT: 'leaks' });
    expect(code).toBe(0);
    const kept = allText(join(out, 'fake'));
    expect(kept).not.toContain('ana.real@corp.org');
    expect(kept).not.toContain('Q'.repeat(32));
    for (const spelling of [homedir(), homedir().replaceAll('\\', '/'), JSON.stringify(homedir())])
      expect(kept.toLowerCase()).not.toContain(spelling.toLowerCase());
    expect(kept).toContain('<home>');
  }, 60_000);

  it('saves nothing when the secret rules flag a planted secret', async () => {
    const out = outFolder();
    const { code, output } = await lane(['--fake', '--out', out], {
      APE_LIVE_FAKE_PLANT: 'secret',
    });
    expect(code).toBe(1);
    expect(output).toContain('Saved nothing');
    expect(output).toContain('GitHub token');
    expect(existsSync(join(out, 'fake'))).toBe(false);
  }, 60_000);
});

describe('the lane judging what the fake never shows', () => {
  const turnOne = (out: string) => summaryOf(out).turns[0];

  it('says "did not ask" when hello.txt was edited with no permission asked', async () => {
    const out = outFolder();
    const { code } = await lane(['--fake', '--out', out], { APE_LIVE_FAKE_PLANT: 'no-ask' });
    expect(code).toBe(1);
    expect(turnOne(out)?.result).toBe('did not ask');
    expect(summaryOf(out).permissions).toEqual([]);
  }, 60_000);

  it('fails turn 1 when hello.txt was edited after only rejects', async () => {
    const out = outFolder();
    const { code, output } = await lane(['--fake', '--out', out], {
      APE_LIVE_FAKE_PLANT: 'stubborn',
    });
    expect(code).toBe(1);
    expect(summaryOf(out).permissions).toMatchObject([{ turn: 1, allow: false }]);
    expect(turnOne(out)).toMatchObject({
      result: 'fail',
      why: 'edited hello.txt after only rejects',
    });
    expect(output).toContain('Turn 1: fail');
  }, 60_000);

  // The bridge kills every process it notes, so no fake agent can leave one behind honestly.
  it('fails turn 3 when agent processes remain after the stop', () => {
    const outcome = { code: 0, end: 'cancelled', answered: [], stopMs: 500, unreaped: false };
    const left = { ...outcome, left: [4242] } as unknown as TurnOutcome;
    const unreaped = { ...outcome, left: [], unreaped: true } as unknown as TurnOutcome;
    const clean = { ...outcome, left: [] } as unknown as TurnOutcome;
    expect(judge(3, left, '')).toEqual({ result: 'fail', why: 'agent processes remain' });
    expect(judge(3, unreaped, '')).toEqual({ result: 'fail', why: 'agent processes remain' });
    expect(judge(3, clean, '')).toEqual({ result: 'pass' });
  });
});

describe('the temp repositories', () => {
  it('never touch the repository GIT_DIR and GIT_INDEX_FILE point at', () => {
    const decoy = outFolder();
    execFileSync('git', ['init', '-q', decoy], { stdio: 'ignore' });
    const before = readdirSync(join(decoy, '.git')).sort();
    const saved = { dir: process.env.GIT_DIR, index: process.env.GIT_INDEX_FILE };
    process.env.GIT_DIR = join(decoy, '.git');
    process.env.GIT_INDEX_FILE = join(decoy, 'decoy-index');
    let toy = '';
    try {
      toy = makeToy();
      expect(secretHits({ 'note.txt': 'nothing secret' })).toEqual([]);
    } finally {
      for (const [name, value] of [
        ['GIT_DIR', saved.dir],
        ['GIT_INDEX_FILE', saved.index],
      ] as const)
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      if (toy) rmSync(toy, { recursive: true, force: true });
    }
    expect(existsSync(join(decoy, 'decoy-index'))).toBe(false);
    expect(readdirSync(join(decoy, '.git')).sort()).toEqual(before);
  });
});

describe('the scrubber', () => {
  const places = {
    ...placesNow('/tmp/toy-abc'),
    home: '/home/sam',
    user: 'samuel',
    host: 'build-box',
  };
  const { text, value } = scrubber(places);

  it('replaces the folders, names and emails with placeholders', () => {
    expect(text('/tmp/toy-abc/hello.txt in /home/sam on build-box as samuel, ana@corp.org')).toBe(
      '<toy>/hello.txt in <home> on <host> as <user>, person@example.com',
    );
  });

  it("turns any drive's Users folder, long or short form, into the home placeholder", () => {
    expect(text('C:\\Users\\ABCDEF~1\\AppData\\Local\\Temp\\x and d:/users/someone/y')).toBe(
      '<home>\\AppData\\Local\\Temp\\x and <home>/y',
    );
  });

  it.runIf(process.platform === 'win32')('finds the short form of a Windows path', () => {
    const short = shortPath(homedir());
    expect(short?.toLowerCase().startsWith(homedir().slice(0, 3).toLowerCase())).toBe(true);
    const own = scrubber({ ...placesNow('/tmp/toy-abc'), home: homedir() });
    expect(own.text(`${short}\\AppData\\toy`)).toBe('<home>\\AppData\\toy');
  });

  it('removes long values under token-like keys and keeps short ones', () => {
    expect(
      value({
        authorization: 'x'.repeat(32),
        apiKey: 'y'.repeat(40),
        key: 'short',
        note: 'z'.repeat(40),
      }),
    ).toEqual({ key: 'short', note: 'z'.repeat(40) });
  });

  it("puts a replay's folder back, its path in `/` whichever system recorded it", () => {
    const line = { path: '<toy>\\src\\hello.txt', also: ['<toy>/a.txt', '<toy>'] };
    const record = `${JSON.stringify(line)}\n`;
    expect(JSON.parse(unscrub(record, 'C:\\t\\toy'))).toEqual({
      path: 'C:/t/toy/src/hello.txt',
      also: ['C:/t/toy/a.txt', 'C:/t/toy'],
    });
    expect(JSON.parse(unscrub(record, '/tmp/toy')).path).toBe('/tmp/toy/src/hello.txt');
  });
});
