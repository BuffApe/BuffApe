import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { agentEnvironment } from './commands/ui/chat/acp/environment.ts';
import {
  createRecorder,
  RECORD_BOUND,
  stderrTail,
  withoutEmails,
} from './commands/ui/chat/acp/record.ts';
import { cleanUp, folder, marker, turn } from './test/acp-turn-helper.ts';

afterAll(cleanUp);

describe("the agent's environment", { timeout: 30_000 }, () => {
  it('passes only the allowlist, the keys that are set, the fixed env and the quiet settings', async () => {
    const env = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      STRAY_SECRET: 'stray-value',
      DATABASE_URL: 'postgres://x',
      MY_KEY: 'k',
      http_proxy: 'http://proxy',
    };
    const { cwd, entries } = await turn({
      scenario: 'env',
      env,
      spec: { keys: ['MY_KEY', 'UNSET_KEY'], env: { FIXED: '1' } },
    });
    const names: string[] = JSON.parse(readFileSync(join(cwd, 'env.json'), 'utf8'));
    expect(names).not.toContain('STRAY_SECRET');
    expect(names).not.toContain('DATABASE_URL');
    expect(names).not.toContain('UNSET_KEY');
    for (const name of ['MY_KEY', 'FIXED', 'http_proxy', 'NPM_CONFIG_LOGLEVEL', 'NODE_NO_WARNINGS'])
      expect(names).toContain(name);
    expect(JSON.stringify(entries)).not.toContain('stray-value');
  });

  it('compares names without case on Windows only', () => {
    const own = {
      Path: 'p',
      my_key: 'k',
      ProgramFiles: 'pf',
      'ProgramFiles(x86)': 'pf86',
      ProgramFilesEvil: 'evil',
      programfiles_x: 'evil',
      xdg_x: 'x',
    };
    expect(agentEnvironment(own, { keys: ['MY_KEY'], env: {} }, 'win32')).toMatchObject({
      Path: 'p',
      my_key: 'k',
      'ProgramFiles(x86)': 'pf86',
    });
    for (const platform of ['win32', 'linux'] as const) {
      const env = agentEnvironment(own, { keys: [], env: {} }, platform);
      expect(env).not.toHaveProperty('ProgramFilesEvil');
      expect(env).not.toHaveProperty('programfiles_x');
    }
    const posix = agentEnvironment(own, { keys: ['MY_KEY'], env: {} }, 'linux');
    expect(posix).not.toHaveProperty('Path');
    expect(posix).not.toHaveProperty('my_key');
    expect(posix).not.toHaveProperty('xdg_x');
    const once = agentEnvironment({ PATH: 'a' }, { keys: [], env: { Path: 'b' } }, 'win32');
    expect(once).toMatchObject({ Path: 'b' });
    expect(once).not.toHaveProperty('PATH');
  });
});

describe("the turn's record", { timeout: 30_000 }, () => {
  it('keeps every message both ways, without _meta, and every decision', async () => {
    const meta = await turn({ scenario: 'meta' });
    expect(meta.entries.some((entry) => entry.dir === 'in')).toBe(true);
    expect(meta.entries.some((entry) => entry.dir === 'out')).toBe(true);
    expect(JSON.stringify(meta.entries)).not.toContain('META-SECRET');
    expect(JSON.stringify(meta.entries)).not.toContain('_meta');
    const asked = await turn({ scenario: 'permission', answer: async () => ({ allow: true }) });
    expect(asked.entries).toContainEqual(
      expect.objectContaining({
        decision: { id: 'p1', outcome: 'allowed', by: 'studio', tool: 'Edit' },
      }),
    );
    const hidden = await turn({ scenario: 'hidden' });
    expect(hidden.entries).toContainEqual(
      expect.objectContaining({ decision: { id: 'h1', outcome: 'refused', by: 'rule' } }),
    );
  });

  it('stops raw traffic at 5 MB with one line saying so, and keeps every other line', () => {
    const path = join(folder('cap'), 'r.jsonl');
    const record = createRecorder(path);
    const big = 'x'.repeat(1024 * 1024);
    for (let i = 0; i < 7; i += 1) record.message('in', { big });
    record.decision({ id: 'late', outcome: 'refused', by: 'rule' });
    record.line({ fail: 'cancelled' });
    const lines = readFileSync(path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(8);
    expect(JSON.parse(lines[4] as string)).toMatchObject({ capped: true });
    expect(JSON.parse(lines[5] as string)).toMatchObject({ decision: { id: 'late' } });
    expect(JSON.parse(lines[6] as string)).toMatchObject({ fail: 'cancelled' });
    expect(JSON.parse(lines[7] as string)).toMatchObject({
      closed: { decisions: { kept: 1, dropped: 0 }, usage: 0 },
    });
  });

  it('keeps at most 2,000 decision lines, each short, and counts the rest at the end', () => {
    const path = join(folder('bound'), 'r.jsonl');
    const record = createRecorder(path);
    for (let i = 0; i < 2100; i += 1)
      record.decision({ id: `${i}${'i'.repeat(5000)}`, outcome: 'refused', by: 'rule' });
    record.line({ done: { session: 's' } });
    const lines = readFileSync(path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2002);
    expect(JSON.parse(lines.at(-1) as string)).toMatchObject({
      closed: { decisions: { kept: 2000, dropped: 100 }, usage: 0 },
    });
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThan(2048);
  });

  it('keeps both decisions and the stderr tail after a turn fills the cap', async () => {
    const { cwd, entries } = await turn({
      scenario: 'capped',
      answer: async () => ({ allow: true }),
      offSchema: true,
    });
    expect(marker(cwd)).toBe(true);
    expect(entries).toContainEqual(expect.objectContaining({ capped: true }));
    const decisions = entries.flatMap((entry) => (entry.decision ? [entry.decision] : []));
    expect(decisions).toEqual([
      { id: 'h1', outcome: 'refused', by: 'rule' },
      { id: 'e1', outcome: 'allowed', by: 'studio', tool: 'Edit' },
    ]);
    expect(entries).toContainEqual(
      expect.objectContaining({ stderr: expect.stringContaining('stderr-after-cap') }),
    );
    expect(entries.at(-2)).toMatchObject({ done: { session: 'fake-session' } });
    expect(entries.at(-1)).toMatchObject({
      closed: { decisions: { kept: 2, dropped: 0 }, usage: 0 },
    });
  });

  it("keeps the agent's key and its account out of the record", async () => {
    const key = 'sk-test-0123456789abcdef';
    const { entries, lines } = await turn({
      scenario: 'secrets',
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, MY_KEY: key },
      spec: { keys: ['MY_KEY'] },
    });
    expect(lines.at(-1)).toEqual({ done: { session: 'fake-session' } });
    const text = JSON.stringify(entries);
    expect(text).toContain('[key]');
    expect(text).toContain('[account]');
    for (const secret of [key, 'person@example.com', 'Example Org'])
      expect(text).not.toContain(secret);
    expect(entries).toContainEqual(
      expect.objectContaining({ stderr: expect.stringContaining('my key is [key]') }),
    );
  });

  it('gives usage its own budget: the latest line kept, the rest counted', () => {
    const path = join(folder('usage'), 'r.jsonl');
    const record = createRecorder(path);
    for (let i = 0; i <= 2000; i += 1) record.line({ usage: { used: i, size: 9 } });
    record.decision({ id: 'after', outcome: 'allowed', by: 'studio' });
    record.line({ done: { session: 's' } });
    const lines = readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ decision: { id: 'after' } });
    expect(lines[1]).toMatchObject({ usage: { used: 2000 } });
    expect(lines[2]).toMatchObject({ done: { session: 's' } });
    expect(lines[3]).toMatchObject({ closed: { decisions: { kept: 1, dropped: 0 }, usage: 2001 } });
  });

  it('keeps 100 config lines of 100,000 mode updates, then the latest at the end, within its bound', () => {
    const path = join(folder('modes'), 'r.jsonl');
    const record = createRecorder(path);
    const config = { modeAsks: false, model: null, effort: null, warnings: [] };
    const pad = 'x'.repeat(4000);
    for (let i = 0; i < 100_000; i += 1) {
      // Each update large, so the traffic cap is reached early and appends stay few.
      const update = { sessionUpdate: 'current_mode_update', currentModeId: `m${i}${pad}` };
      record.message('in', { jsonrpc: '2.0', method: 'session/update', params: { update } });
      record.line({ config: { ...config, mode: `m${i}${pad}` } });
    }
    record.line({ fail: 'cancelled' });
    const kept = readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const configs = kept.filter((entry) => entry.config);
    expect(configs).toHaveLength(101);
    expect(configs.at(-1)).toMatchObject({ config: { mode: expect.stringMatching(/^m99999x/) } });
    expect(kept.at(-1)).toMatchObject({ closed: { config: { kept: 100, dropped: 99_900 } } });
    expect(statSync(path).size).toBeLessThan(RECORD_BOUND);
  });

  it('cuts every agent value on the end lines to a fixed size', () => {
    const path = join(folder('end'), 'record.jsonl');
    const record = createRecorder(path);
    const long = '\u0001'.repeat(100_000);
    record.line({
      config: {
        mode: long,
        modeAsks: false,
        unknownMode: long,
        model: long,
        effort: long,
        warnings: ['mode'],
      },
    });
    record.line({ done: { session: 'x'.repeat(100_000) } });
    const [, config, done] = readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(config.config.mode).toHaveLength(200);
    expect(config.config.model).toHaveLength(200);
    expect(config.config.unknownMode).toHaveLength(64);
    expect(done.done.session).toHaveLength(256);
    expect(statSync(path).size).toBeLessThan(4 * 8 * 1024 + 2048);
  });

  it('writes mode changes through the same budget in a turn', async () => {
    const { entries, lines } = await turn({ scenario: 'modeflood' });
    expect(lines.filter((line) => 'config' in line)).toHaveLength(1001);
    expect(entries.filter((entry) => entry.config)).toHaveLength(101);
    expect(entries.findLast((entry) => entry.config)).toMatchObject({
      config: { mode: 'yolo', modeAsks: false },
    });
    expect(entries.at(-1)).toMatchObject({ closed: { config: { kept: 100, dropped: 901 } } });
  });

  it('keeps a decision sent after a flood of config, usage and errors', () => {
    const path = join(folder('flood'), 'r.jsonl');
    const record = createRecorder(path);
    const config = { mode: 'x', modeAsks: false, model: null, effort: null, warnings: [] };
    for (let i = 0; i < 5000; i += 1) {
      record.line({ config: { ...config, mode: `m${i}` } });
      record.line({ usage: { used: i, size: 9 } });
      record.stderr(`error ${i} ${'e'.repeat(3000)}`);
    }
    record.decision({ id: 'late', outcome: 'refused', by: 'rule' });
    record.line({ fail: 'crashed' });
    const kept = readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(kept).toContainEqual(
      expect.objectContaining({ decision: expect.objectContaining({ id: 'late' }) }),
    );
    expect(kept.at(-1)).toMatchObject({
      closed: {
        decisions: { kept: 1, dropped: 0 },
        config: { kept: 100, dropped: 4900 },
        errors: { kept: 100, dropped: 4900 },
        usage: 5000,
      },
    });
    expect(kept.at(-4)).toMatchObject({ config: { mode: 'm4999' } });
  });

  it('hides email addresses in any script', () => {
    const text = 'from josé@exämple.com and ana@例え.jp, not a@b or @handle';
    expect(withoutEmails(text)).toBe('from [email] and [email], not a@b or @handle');
  });

  it('keeps no email, in an error, a sign-in error or stderr', async () => {
    const status = await turn({ scenario: 'emails' });
    const opened = await turn({ scenario: 'emailsnew' });
    const text = JSON.stringify([status.entries, opened.entries]);
    for (const email of ['ana.status@example.com', 'bob.new@example.org', 'cy.stderr@example.net'])
      expect(text).not.toContain(email);
    expect(text).toContain('no plan for [email]');
    expect(text).toContain('workspace of [email] is full');
    expect(opened.entries).toContainEqual(
      expect.objectContaining({ stderr: expect.stringContaining('signed in as [email]') }),
    );
  });

  it("keeps stderr's last 2,000 characters without the known noise", () => {
    const text = `${'a'.repeat(3000)}\nnoise: update available\r\nreal error\n`;
    const tail = stderrTail(text, [/^noise:/]);
    expect(tail.endsWith('real error')).toBe(true);
    expect(tail).not.toContain('noise');
    expect(tail.length).toBe(2000);
  });
});

describe('a replayed record', { timeout: 60_000 }, () => {
  it('plays two recorded sessions back to the same lines', async () => {
    for (const scenario of ['basic', 'permission']) {
      const answer = async () => ({ allow: true });
      const first = await turn({ scenario, answer });
      // In the first run's folder, so the recorded paths are the same.
      const spec = { cwd: first.cwd, root: first.cwd };
      const again = await turn({ scenario, answer, replayOf: first.record, spec });
      expect(again.code).toBe(first.code);
      expect(again.lines).toEqual(first.lines);
      expect(again.calls).toEqual(first.calls);
    }
  });
});
