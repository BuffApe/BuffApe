import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentsRoute } from './commands/ui/agents-route.ts';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import { freshArgs } from './commands/ui/chat/fresh-launch.ts';
import { parseFindings } from './commands/ui/chat/fresh-prompts.ts';
import { freshRoutes } from './commands/ui/chat/fresh-routes.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { answer, CRITIQUE, fakeAgent, planningChat } from './test/fresh-fixture.ts';
import { promptText } from './test/prompt-text.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'fresh-check-'));
  vi.stubEnv('HOME', root);
  vi.stubEnv('USERPROFILE', root);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

const prototypeChat = (): Chat => ({ ...planningChat('prototype', []), work: 'design' });
async function report(folder: string, commit: string, createdAt = new Date().toISOString()) {
  await mkdir(join(folder, 'prototype/snapshots', commit), { recursive: true });
  await writeFile(
    join(folder, 'prototype/snapshots', commit, 'report.json'),
    JSON.stringify({ commit, createdAt, themes: [], locales: [], scenes: [], problems: [] }),
  );
}
const settle = () => new Promise((done) => setTimeout(done, 30));
const report1 = 'prototype/snapshots/aaa1111';
const report2 = 'prototype/snapshots/bbb2222';

describe('the critique, once per report', () => {
  it('never runs twice for a report critiqued before another one', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    const change = join(root, 'change');
    expect(fresh.afterSnapshot({ checkout: root }, report1)).toBe(true);
    await answer(launches[0], CRITIQUE);
    expect(fresh.afterSnapshot({ change: 'C-002', checkout: change }, report2)).toBe(true);
    await answer(launches[1], CRITIQUE);
    expect(fresh.afterSnapshot({ checkout: root }, report1)).toBe(false);
    expect(new FreshLooks(root, start, vi.fn()).afterSnapshot({ checkout: root }, report1)).toBe(
      false,
    );
    expect(launches).toHaveLength(2);
  });

  it('counts only a report the Prototype turn wrote after it began', async () => {
    const { start } = fakeAgent();
    await report(root, 'aaa1111', '2020-01-01T00:00:00.000Z');
    new FreshLooks(root, start, vi.fn()).afterTurn(prototypeChat(), 1, Date.now());
    await settle();
    expect(start).not.toHaveBeenCalled();
  });

  it('records a reply without the critique’s shape as failed, and writes no file', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterSnapshot({ checkout: root }, report1);
    expect(promptText(launches[0]?.input ?? '')).toContain('# Critique');
    await answer(launches[0], 'I couldn’t write design/critique.md: permission denied.');
    expect(fresh.read('prototype').critique?.state).toBe('failed');
    await expect(readFile(join(root, 'design/critique.md'), 'utf8')).rejects.toThrow();
    // A failed critique may run again for the same report.
    expect(fresh.afterSnapshot({ checkout: root }, report1)).toBe(true);
  });

  it('queues one passing snapshot that arrives while a critique runs', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterSnapshot({ checkout: root }, report1);
    expect(fresh.afterSnapshot({ checkout: root }, report2)).toBe(false);
    expect(launches).toHaveLength(1);
    await answer(launches[0], CRITIQUE);
    expect(launches).toHaveLength(2);
    expect(promptText(launches[1]?.input ?? '')).toContain(report2);
  });
});

describe('the fresh turn’s limits', () => {
  it('loads no user, project or local settings, keeps the product’s denies, runs exact checks', async () => {
    await mkdir(join(root, '.claude'));
    await writeFile(
      join(root, '.claude/settings.json'),
      JSON.stringify({ permissions: { allow: ['Bash(pnpm:*)'], deny: ['Read(./private/**)'] } }),
    );
    const args = freshArgs({ folder: root, prompt: 'p', checks: true, home: root }, '{}');
    expect(args).toContain('--setting-sources=');
    expect(args).not.toContain('Bash(pnpm:*)');
    const denied = args.slice(args.indexOf('--disallowedTools') + 1);
    expect(denied).toEqual(expect.arrayContaining(['Agent', 'Task', 'Read(./private/**)']));
    const allowed = args.slice(
      args.indexOf('--allowedTools') + 1,
      args.indexOf('--disallowedTools'),
    );
    expect(allowed).toEqual(
      expect.arrayContaining(['Bash(pnpm ape design check)', 'Bash(pnpm ape i18n check)']),
    );
    expect(allowed.some((rule) => rule.includes(':*'))).toBe(false);
  });

  it('treats findings that are all malformed as a failed review', () => {
    expect(parseFindings('{"findings": [1, "", {"text": "x"}]}')).toBeUndefined();
    expect(parseFindings('{"findings": []}')).toEqual([]);
  });
});

it('writes plan/agents.md through one queue for agents and the review setting', async () => {
  const fresh = new FreshLooks(root, fakeAgent().start, vi.fn());
  const review = freshRoutes(fresh, root)[2];
  const agents = agentsRoute(root);
  const request = (body: unknown) =>
    ({ params: {}, body: async () => body, level: undefined }) as unknown as UiRequest;
  await Promise.all([
    agents.handle(request({ role: 'validation', agent: 'codex' })),
    review?.handle(request({ on: false })),
    agents.handle(request({ role: 'coding', agent: 'claude' })),
  ]);
  const file = await readFile(join(root, 'plan/agents.md'), 'utf8');
  expect(file).toContain('review: false');
  expect(file).toContain('validation: codex');
  expect(file).toContain('coding: claude');
});

describe('what a fresh turn keeps without loading settings files', () => {
  it('names the critique skill’s file, since the turn loads no skills', () => {
    const { start, launches } = fakeAgent();
    new FreshLooks(root, start, vi.fn()).afterSnapshot({ checkout: root }, report1);
    expect(promptText(launches[0]?.input ?? '')).toContain('.claude/skills/ape-critique/SKILL.md');
  });

  it('keeps the person’s deny rules and sign-in keys, never their allow rules, hooks or servers', async () => {
    await mkdir(join(root, '.claude'));
    await writeFile(
      join(root, '.claude/settings.json'),
      JSON.stringify({
        permissions: { allow: ['Bash(rm:*)'], deny: ['Read(~/notes/**)'] },
        env: { ANTHROPIC_BASE_URL: 'https://gateway.example.test' },
        apiKeyHelper: 'node key-helper.js',
        hooks: { PreToolUse: [] },
        mcpServers: { tool: { command: 'tool' } },
      }),
    );
    const { start, launches } = fakeAgent();
    new FreshLooks(root, start, vi.fn()).afterSnapshot({ checkout: root }, report1);
    const args = launches[0]?.args ?? [];
    expect(args).toContain('Read(~/notes/**)');
    expect(args).not.toContain('Bash(rm:*)');
    const file = args[args.indexOf('--settings') + 1] as string;
    const settings = JSON.parse(await readFile(file, 'utf8'));
    expect(settings).toEqual({
      disableAllHooks: true,
      env: { ANTHROPIC_BASE_URL: 'https://gateway.example.test' },
      apiKeyHelper: 'node key-helper.js',
    });
    await answer(launches[0], CRITIQUE);
    await expect(readFile(file, 'utf8')).rejects.toThrow();
  });

  it('marks a turn a dead studio left running as failed when the studio starts', async () => {
    await mkdir(join(root, '.ape/fresh'), { recursive: true });
    const at = new Date().toISOString();
    await writeFile(
      join(root, '.ape/fresh/review-journeys.json'),
      JSON.stringify({ state: 'running', agent: 'claude', at, findings: [] }),
    );
    await writeFile(
      join(root, '.ape/fresh/critique.json'),
      JSON.stringify({ state: 'running', agent: 'claude', at }),
    );
    const fresh = new FreshLooks(root, fakeAgent().start, vi.fn());
    expect(fresh.read('journeys').review?.state).toBe('failed');
    expect(fresh.read('prototype').critique?.state).toBe('failed');
  });
});
