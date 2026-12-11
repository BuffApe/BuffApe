import { readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { readAgentsFile } from './commands/agents-file.ts';
import { agentsRoute } from './commands/ui/agents-route.ts';
import { localIdentity } from './commands/ui/host.ts';
import { levelRoute } from './commands/ui/level-route.ts';
import { t } from './commands/ui/save-messages.ts';
import * as saves from './commands/ui/save-route.ts';
import { clearProducts, git, product } from './test/autopilot-fixture.ts';

afterAll(clearProducts);
afterEach(() => vi.restoreAllMocks());

it.each([
  ['the default agent', { role: 'loop', agent: 'codex' }],
  ['an added agent', { role: 'added', agent: 'amp', on: true }],
] as const)(
  '%s waits for no level save: refused as busy, it leaves the file alone',
  async (_, change) => {
    const root = product('auto');
    const agents = agentsRoute(root);
    const send = () => agents.handle({ params: {}, body: async () => change } as never);
    let release!: () => void;
    const held = new Promise<void>((done) => {
      release = done;
    });
    let reached!: () => void;
    const committing = new Promise<void>((done) => {
      reached = done;
    });
    const original = saves.studioSave;
    // The level save stops after it staged its tree, just before its commit.
    vi.spyOn(saves, 'studioSave').mockImplementationOnce(
      (target, body, viewer, auto, options = {}) =>
        original(target, body, viewer, auto, {
          ...options,
          review: async () => {
            reached();
            await held;
          },
        }),
    );
    const level = levelRoute(root).handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ level: 'auto', neverAsk: true }),
      identity: localIdentity(),
      hosted: false,
    });
    await committing;
    const file = join(root, 'plan', 'agents.md');
    const before = await readFile(file);
    expect(await send()).toEqual({ status: 409, body: { ok: false, error: t('ui.save.busy') } });
    expect((await readFile(file)).equals(before)).toBe(true);
    release();
    expect(await level).toMatchObject({ status: 202, body: { ok: true } });
    // The level save committed only its own change.
    expect(git(root, 'status', '--porcelain', '--', 'plan/agents.md')).toBe('');
    expect(git(root, 'show', 'HEAD:plan/agents.md')).not.toContain('amp');
    expect(git(root, 'show', 'HEAD:plan/agents.md')).not.toContain('default: codex');
    // Once the level save is done, the same change applies.
    expect(await send()).toEqual({ status: 202, body: { ok: true } });
    const after = await readAgentsFile(root);
    if (change.role === 'loop') expect(after?.default).toBe('codex');
    else expect(after?.added).toEqual(['amp']);
  },
  60_000,
);
