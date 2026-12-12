import { describe, expect, it } from 'vitest';
import { activityOf, plainName } from './activity.ts';
import type { PanelMessage } from './panelLines.ts';

const you = (text = 'Make the notes list sortable'): PanelMessage => ({ from: 'you', text });
const said = (text: string): PanelMessage => ({ from: 'agent', text });
const call = (
  verb: NonNullable<PanelMessage['tool']>['verb'],
  ...targets: string[]
): PanelMessage => ({
  from: 'system',
  text: `${verb} ${targets.join(', ')}`,
  tool: { verb, targets },
});
const now = (...messages: PanelMessage[]) => activityOf([you(), ...messages]);

describe('what the agent is doing now, in plain words', () => {
  it('starts, then thinks after its own words, then names its latest call', () => {
    expect(now()).toEqual({ key: 'start' });
    expect(now(said('Looking at the list first.'))).toEqual({ key: 'thinking' });
    expect(now(call('read', 'src/notes/List.tsx'))).toEqual({ key: 'read', name: 'List.tsx' });
    expect(now(call('read', 'a.ts'), said('Found it.'))).toEqual({ key: 'thinking' });
  });

  it('counts many reads and leaves files unnamed when their names are not plain', () => {
    expect(now(call('read', 'a.ts', 'b.ts', 'c.ts'))).toEqual({ key: 'readMany', count: 3 });
    expect(now(call('read', '.env.production'))).toEqual({ key: 'readSome' });
    expect(now(call('edit', `src/${'x'.repeat(80)}.ts`))).toEqual({ key: 'editSome' });
    expect(now(call('edit', 'src/a.ts', 'src/b.ts'))).toEqual({ key: 'editSome' });
    expect(now(call('write', 'src/notes/Sort.tsx'))).toEqual({ key: 'write', name: 'Sort.tsx' });
  });

  it('names a command by what it is for, and a web call by its site', () => {
    expect(now(call('ran', 'pnpm test --run'))).toEqual({ key: 'tests' });
    expect(now(call('ran', 'pnpm typecheck'))).toEqual({ key: 'checks' });
    expect(now(call('ran', 'pnpm install'))).toEqual({ key: 'install' });
    expect(now(call('ran', 'pnpm ape prototype snapshot --scene x'))).toEqual({ key: 'design' });
    expect(now(call('ran', 'node scripts/tidy.mjs'))).toEqual({ key: 'run' });
    expect(now(call('search', 'sortBy'))).toEqual({ key: 'search' });
    expect(now(call('fetch', 'https://www.example.test/docs/a'))).toEqual({
      key: 'web',
      name: 'example.test',
    });
    expect(now(call('fetch', 'zod enum docs'))).toEqual({ key: 'webSearch' });
    expect(now(call('other', 'TodoWrite'))).toEqual({ key: 'plan' });
    expect(now(call('other', 'mcp__ape__design_check'))).toEqual({ key: 'design' });
    expect(now(call('other', 'custom_tool'))).toEqual({ key: 'other' });
  });

  it("counts only this turn: an earlier turn's calls are over", () => {
    expect(activityOf([you(), call('ran', 'pnpm test'), you('And the empty list?')])).toEqual({
      key: 'start',
    });
  });

  it('shows a name only when it reads plainly', () => {
    expect(plainName('src/notes/List.tsx')).toBe('List.tsx');
    expect(plainName('C:\\work\\app\\README.md')).toBe('README.md');
    expect(plainName('~/.gnupg/private-keys')).toBeUndefined();
    expect(plainName('a b.ts')).toBeUndefined();
    expect(plainName('---')).toBeUndefined();
    expect(plainName(undefined)).toBeUndefined();
  });
});
