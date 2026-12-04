// The Autopilot loop's critique turn (S4): its checks run only through this CLI's own bin, and it
// cannot read the design/critique.md a building agent may have written. The studio's own critique
// keeps its commands.
import { existsSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { runCritic } from './commands/prototype/approver.ts';
import { freshArgs, OWN_BIN } from './commands/ui/chat/fresh-launch.ts';

const own = (command: string) => `Bash(node "${OWN_BIN}" ${command})`;

it('the loop critique runs checks through the CLI bin and is denied design/critique.md', () => {
  expect(existsSync(OWN_BIN)).toBe(true);
  const args = freshArgs({ folder: '/p', prompt: '', checks: true, loop: true }, '{}');
  expect(args).toEqual(expect.arrayContaining([own('design check'), own('i18n check')]));
  expect(args).not.toContain('Bash(pnpm ape design check)');
  const denied = args.slice(args.indexOf('--disallowedTools'));
  expect(denied).toEqual(expect.arrayContaining(['Read(//**/design/critique.md)']));
});

it("the studio's own critique keeps pnpm ape and its file", () => {
  const args = freshArgs({ folder: '/p', prompt: '', checks: true }, '{}');
  expect(args).toContain('Bash(pnpm ape design check)');
  expect(args).not.toContain('Read(//**/design/critique.md)');
});

it("runCritic launches the loop's critique, and tells it the bin's commands", async () => {
  let seen: { args: string[] } | undefined;
  const start = vi.fn((command: { args: string[] }) => {
    seen = command;
    throw new Error('no launch in tests');
  });
  const deps = { root: '/p', start, settings: undefined, env: {} } as never;
  expect(await runCritic('prototype/snapshots/abc', deps)).toMatchObject({ state: 'launch' });
  expect(seen?.args).toEqual(expect.arrayContaining([own('design check')]));
});
