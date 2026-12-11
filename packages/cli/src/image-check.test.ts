import { AGENT_TABLE, type AgentTableRow } from '@buffcore/contracts/workbench';
import { describe, expect, it } from 'vitest';
import { DEV_COMMANDS, imageCheckScript } from './commands/server/image-check.ts';

/** The names the deploy's image check looks for: the commands it tests, the packages it finds. */
function checked(): { commands: string[]; packages: string[] } {
  const script = imageCheckScript();
  const commands = (/^for c in ([^;]+); do/.exec(script)?.[1] ?? '').split(' ');
  const packages = [...script.matchAll(/-path '\*\/node_modules\/([^']+)'/g)].map(
    (m) => m[1] as string,
  );
  return { commands, packages };
}

describe("deploy's image check", () => {
  it("looks for every agent table row's npm package and command, with no edit for a new row", () => {
    const { commands, packages } = checked();
    for (const row of AGENT_TABLE as readonly AgentTableRow[]) {
      expect(commands).toContain(row.bin);
      if (row.package) expect(packages).toContain(row.package);
    }
    expect(packages).toEqual(expect.arrayContaining(['@google/gemini-cli', '@github/copilot']));
    expect(commands).toEqual(expect.arrayContaining(['agy', 'kiro-cli', 'vibe-acp', 'gemini']));
  });

  it('keeps refusing cursor-agent, which no table row names', () => {
    expect(DEV_COMMANDS).toContain('cursor-agent');
    expect(/^for c in ([^;]+); do/.exec(imageCheckScript())?.[1]?.split(' ')).toContain(
      'cursor-agent',
    );
  });

  it('still looks for the development tools, each name once', () => {
    const { commands, packages } = checked();
    for (const tool of ['git', 'npm', 'npx', 'pnpm', 'yarn', 'corepack', 'tsc', 'vitest'])
      expect(commands).toContain(tool);
    expect(commands).toEqual(expect.arrayContaining(['biome', 'playwright']));
    expect(new Set(commands).size).toBe(commands.length);
    expect(new Set(packages).size).toBe(packages.length);
    expect(packages).toEqual(
      expect.arrayContaining(['@anthropic-ai/claude-code', '@openai/codex', 'opencode-ai']),
    );
  });

  it('names only plain package and command names, safe inside its single quotes', () => {
    const { commands, packages } = checked();
    for (const name of [...commands, ...packages]) expect(name).toMatch(/^[@\w./-]+$/);
  });
});
