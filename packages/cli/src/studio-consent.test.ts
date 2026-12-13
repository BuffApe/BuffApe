// C10: in a studio agent's turn, `ape usage on`, `ape letter` and `ape report send` are refused
// for every agent (the person answers in the studio itself); `ape usage off` is not.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClientContext, InitializeResponse } from '@agentclientprotocol/sdk';
import { AGENT_TABLE, type AgentTableRow } from '@buffcore/contracts/workbench';
import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TURN, addConsentGuard, consentCommand } from './commands/consent-guard.ts';
import { agentEnvironment } from './commands/ui/chat/acp/environment.ts';
import { openSession } from './commands/ui/chat/acp/session.ts';
import type { AcpSpec } from './commands/ui/chat/acp/spec.ts';
import { type AcpDecider, ruleVerdict } from './commands/ui/chat/acp-decide.ts';
import { codexOverrides } from './commands/ui/chat/codex-overrides.ts';
import { neverRefused } from './commands/ui/chat/limit-text.ts';
import { hookAnswer } from './commands/ui/chat/limits.ts';
import { OPENCODE_LIMITS, openCodeConfig } from './commands/ui/chat/opencode-config.ts';
import { PLANNING_LIMITS } from './commands/ui/chat/planning-limits.ts';
import { turnEnvironment } from './commands/ui/chat/process.ts';
import { usageAnswer } from './commands/usage.ts';
import { readState } from './community-state.ts';

const REFUSED = [
  'pnpm exec ape usage on',
  'npx -y @buffcore/cli letter no',
  'node node_modules/@buffcore/cli/bin/ape.mjs report send d1',
  'ape usage on',
  'pnpm ape usage on',
  'pnpm ape usage  on',
  'npx -y ape --json usage on',
  'node packages/cli/bin/ape.mjs usage "on"',
  'npx @buffcore/cli usage on',
  'pnpm ape letter someone@example.com',
  'ape letter no',
  'pnpm ape report send d1',
  "sh -c 'pnpm ape report send d1'",
  'A=1 ape report send d1',
];
const OPEN = ['ape usage off', 'pnpm ape usage off --json', 'ape usage sample', 'ape report draft'];
const folder = tmpdir();

const claude = (command: string, neverAsk: boolean) =>
  hookAnswer(
    JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: folder }),
    'build',
    'review',
    '',
    neverAsk,
  );

afterEach(() => vi.unstubAllEnvs());

describe('a studio agent turn', () => {
  it('refuses the three for Claude Code (the hook) and ACP agents, at either setting', () => {
    for (const neverAsk of [true, false])
      for (const command of REFUSED) {
        expect(claude(command, neverAsk)?.decision, command).toBe('deny');
        const d = { work: 'build', level: 'review', folder, neverAsk } as unknown as AcpDecider;
        const verdict = ruleVerdict({ tool: 'Bash', input: { command } }, d);
        expect(verdict, command).toMatchObject({ allow: false });
      }
  });

  it('shows the refusal as refused in the chat', () => {
    expect(neverRefused(String(claude('ape usage on', true)?.reason))).toBe(true);
  });

  it('lets ape usage off and the other usage commands run', () => {
    for (const command of OPEN) expect(claude(command, true)?.decision, command).toBeUndefined();
  });

  it("refuses them in OpenCode's overlay and Claude's planning deny rules", () => {
    for (const command of [
      'ape usage on',
      'pnpm ape letter',
      'npx ape report send',
      'pnpm exec ape usage on',
      'npx -y ape letter',
      'node *ape.mjs report send',
    ]) {
      expect(OPENCODE_LIMITS.bash[`${command} *`]).toBe('deny');
      expect(PLANNING_LIMITS).toContain(`Bash(${command}:*)`);
      expect(PLANNING_LIMITS).toContain(`PowerShell(${command}:*)`);
    }
    expect(Object.keys(OPENCODE_LIMITS.bash).some((k) => k.includes('usage off'))).toBe(false);
  });

  it("refuses an expansion where the command's own word stands, and nothing else", () => {
    const shell = (text: string) => text.replaceAll('[', '${');
    for (const command of [
      shell('ape usage [X:-on}'),
      'ape usage $(echo on)',
      'ape usage `echo on`',
      'ape report $(echo send) d1',
    ])
      expect(claude(command, true)?.decision, command).toBe('deny');
    for (const command of [
      `git commit -m "$(cat <<'EOF'
fix: memory usage on load
EOF
)"`,
      shell('for f in src/usage/*.ts; do wc -l "[f}"; done'),
      'git commit -m "say `letter` plainly"',
      'echo $(date) && echo report && echo send',
    ])
      expect(claude(command, true)?.decision, command).toBeUndefined();
  });

  it('starts every ACP agent with the marker on the ape MCP server', async () => {
    const rows = (AGENT_TABLE as readonly AgentTableRow[]).filter((row) => row.path === 'acp');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const calls: { mcpServers?: { env: unknown }[] }[] = [];
      const agent = {
        request: async (_method: string, params: (typeof calls)[number]) => {
          calls.push(params);
          return { sessionId: 'ses-1' };
        },
      } as unknown as ClientContext;
      const spec = {
        cwd: '.',
        mcp: { name: 'ape', command: 'node', args: ['ape.mjs', 'mcp'] },
        session: null,
        history: null,
        authMethod: null,
      } as unknown as AcpSpec;
      await openSession(agent, spec, { protocolVersion: 1 } as InitializeResponse, (r) => r);
      expect(calls[0]?.mcpServers?.[0]?.env, row.id).toEqual([{ name: AGENT_TURN, value: '1' }]);
    }
  });

  it("denies the MCP report tools in every OpenCode turn's overlay", () => {
    for (const contained of [true, false]) {
      const { permission } = JSON.parse(openCodeConfig({ contained, folder, work: 'coding' }));
      expect(permission.ape_report_send).toBe('deny');
      expect(permission.ape_report_draft).toBe('deny');
    }
  });

  it("sets the marker in every Codex turn's shell policy, and in an ACP agent's environment", () => {
    const empty = mkdtempSync(join(tmpdir(), 'ape-consent-codex-'));
    for (const work of ['coding', 'design', 'loop'] as const) {
      const args = codexOverrides(work, empty);
      const set = args.find((a) => a.startsWith('shell_environment_policy.set='));
      expect(set, work).toContain(`${AGENT_TURN}="1"`);
      expect(args.filter((a) => a.startsWith('shell_environment_policy.set='))).toHaveLength(1);
    }
    expect(agentEnvironment({}, { keys: [], env: {} })[AGENT_TURN]).toBe('1');
    rmSync(empty, { recursive: true, force: true });
  });

  it('carries the marker the commands refuse under (Codex has no hook)', () => {
    expect(turnEnvironment({ APE_AGENT_TURN: '0' }, folder)[AGENT_TURN]).toBe('1');
  });
});

describe('the consent guard', () => {
  const run = async (argv: string[], env: NodeJS.ProcessEnv) => {
    const ran: string[] = [];
    const program = new Command('ape').exitOverride();
    program.configureOutput({ writeErr: () => {} });
    addConsentGuard(program, env);
    const usage = program.command('usage');
    for (const name of ['on', 'off'])
      usage.command(name).action(() => {
        ran.push(`usage ${name}`);
      });
    program
      .command('letter')
      .argument('<email>')
      .action(() => {
        ran.push('letter');
      });
    program
      .command('report')
      .command('send')
      .argument('<id>')
      .action(() => {
        ran.push('report send');
      });
    const error = await program.parseAsync(argv, { from: 'user' }).then(
      () => null,
      (e: Error) => e.message,
    );
    return { ran, error };
  };

  it('names exactly the three commands', () => {
    expect(consentCommand(['usage', 'on'])).toBe('usage on');
    expect(consentCommand(['letter'])).toBe('letter');
    expect(consentCommand(['report', 'send'])).toBe('report send');
    expect(consentCommand(['usage', 'off'])).toBeNull();
    expect(consentCommand(['report', 'draft'])).toBeNull();
  });

  it('refuses them under the marker, and runs usage off', async () => {
    const turn = { [AGENT_TURN]: '1' };
    for (const argv of [
      ['usage', 'on'],
      ['letter', 'a@example.com'],
      ['report', 'send', 'd1'],
    ]) {
      const { ran, error } = await run(argv, turn);
      expect(ran, argv.join(' ')).toEqual([]);
      expect(error).toContain("doesn't run in an agent's turn");
    }
    expect((await run(['usage', 'off'], turn)).ran).toEqual(['usage off']);
    expect((await run(['usage', 'on'], {})).ran).toEqual(['usage on']);
  });

  it("leaves the person's own studio actions alone: the routes call the functions in-process", () => {
    const home = mkdtempSync(join(tmpdir(), 'ape-consent-home-'));
    vi.stubEnv(AGENT_TURN, '1');
    usageAnswer('on', { home, print: () => {} });
    expect(readState(home).usage).toBe('on');
    rmSync(home, { recursive: true, force: true });
  });
});
