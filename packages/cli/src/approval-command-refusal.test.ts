import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, expect, it, vi } from 'vitest';
import { ApprovalRefusal } from './commands/approval-rules.ts';
import { apeJson, COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { MilestoneVersionsPending } from './commands/prototype/milestone-key.ts';
import { commandT } from './commands/ui/commands.ts';
import { captureCompareCommand } from './commands/ui/snapshot-diagnostics-command.ts';
import { diagnosticsText } from './commands/ui/snapshot-view.ts';
import { boundaryFixture } from './test/approval-boundary-fixture.ts';
import { brief, cleanup, put } from './test/milestone-fixture.ts';
import { message } from './test/milestone-refusal-fixture.ts';

// These build a Git fixture with a multi-MiB record; the default 5 s is too short under a loaded run.
vi.setConfig({ testTimeout: 30_000 });

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/ape.mjs', import.meta.url));
const versionsTool = COMMAND_TOOLS.prototype_versions;
const compareTool = COMMAND_TOOLS.prototype_compare;
if (!versionsTool || !compareTool) throw new Error('Missing prototype MCP tools');
afterEach(cleanup);
async function run(args: string[], cwd: string) {
  try {
    return {
      code: 0,
      ...(await exec(process.execPath, [cli, ...args], {
        cwd,
        windowsHide: true,
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, LC_ALL: 'en', APE_AI_MODE: 'fixture' },
      })),
    };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}
function mixed() {
  const f = boundaryFixture(['C-001', 'C-002', 'C-003']);
  put(f.root, 'buffcore.config.ts', 'export default {};');
  for (const id of ['C-002', 'C-003'])
    put(f.root, `plan/changes/${id}-notes.md`, brief(id, 'M-001'));
  return f;
}
it.each(['text', 'json', 'mcp'])(
  'unfiltered versions preserve legacy rows and refuse keyed rows (%s)',
  async (mode) => {
    const f = mixed();
    const args = ['prototype', 'versions'];
    const answer =
      mode === 'mcp'
        ? {
            code: 0,
            stdout: await apeJson(versionsTool.args({}), f.root, run),
            stderr: '',
          }
        : await run([...args, ...(mode === 'json' ? ['--json'] : [])], f.root);
    expect(answer.code).toBe(0);
    if (mode === 'text') {
      expect(answer.stdout).toContain('C-001');
      expect(answer.stdout.split(message)).toHaveLength(2);
    } else {
      expect(JSON.parse(answer.stdout)).toEqual({
        ok: true,
        changes: [
          f.records[0],
          ...['C-002', 'C-003'].map((change) => ({
            change,
            versions: [],
            approvalRefusal: message,
          })),
        ],
      });
    }
  },
);
it.each(['text', 'json', 'mcp'])(
  'compare preserves only the fixed pending sentence and exit 1 (%s)',
  async (mode) => {
    const f = mixed();
    const args = compareTool.args({ change: 'C-002', a: 1 });
    let code: number | null = null;
    const runner = async (args: string[], cwd: string) => {
      const value = await run(args, cwd);
      code = value.code;
      return value;
    };
    const answer =
      mode === 'mcp'
        ? { stdout: await apeJson(args, f.root, runner), stderr: '' }
        : await runner([...args, ...(mode === 'json' ? ['--json'] : [])], f.root);
    expect(code).toBe(1);
    if (mode === 'text') expect(answer.stderr.trim()).toBe(message);
    else
      expect(JSON.parse(answer.stdout)).toMatchObject({
        ok: false,
        error: message,
        output: message,
        diagnostics: { findings: [], total: 0, sentence: 'prototype.milestonePending' },
      });
  },
);
it.each([false, true])(
  'change reports the pending refusal as a failed action, json=%s',
  async (json) => {
    const f = mixed();
    const answer = await run(['change', 'C-002', ...(json ? ['--json'] : [])], f.root);
    expect(answer.code).toBe(1);
    if (json) expect(JSON.parse(answer.stdout)).toEqual({ ok: false, message });
    else expect(answer.stdout.trim()).toBe(message);
  },
);
it('the diagnostics exception accepts a closed token, never an arbitrary exception message', async () => {
  const f = mixed();
  for (const error of [
    new Error('FS1_PRIVATE_MARKER'),
    new ApprovalRefusal('FS1_PRIVATE_MARKER'),
  ]) {
    const result = await captureCompareCommand(
      () => {
        throw error;
      },
      () => f.root,
    );
    expect(result.kind).not.toBe('passed');
    if (result.kind !== 'passed') {
      expect(diagnosticsText(result.diagnostics)).toBe(commandT('ui.compare.unexpected'));
      expect(JSON.stringify(result)).not.toContain('FS1_PRIVATE_MARKER');
    }
  }
  const pending = new MilestoneVersionsPending();
  pending.message = 'FS1_PRIVATE_MARKER';
  const result = await captureCompareCommand(
    () => {
      throw pending;
    },
    () => f.root,
  );
  expect(result.kind).toBe('failed');
  if (result.kind !== 'passed') expect(diagnosticsText(result.diagnostics)).toBe(message);
});
