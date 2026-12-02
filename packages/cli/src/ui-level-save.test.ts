import type { IncomingMessage } from 'node:http';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import {
  committedLevel,
  effectiveLevel,
  effectiveNeverAsk,
  readAgentsFile,
} from './commands/agents-file.ts';
import { agentsRoute } from './commands/ui/agents-route.ts';
import { localIdentity } from './commands/ui/host.ts';
import { levelRoute } from './commands/ui/level-route.ts';
import { onFactsChanged } from './commands/ui/merge-events.ts';
import * as saves from './commands/ui/save-route.ts';
import { clearProducts, fixtureEngine, git, product, put } from './test/autopilot-fixture.ts';

afterAll(clearProducts);
afterEach(() => vi.restoreAllMocks());

function holdSelection() {
  let release!: () => void;
  const pending = new Promise<void>((done) => {
    release = done;
  });
  const original = saves.studioSave;
  vi.spyOn(saves, 'studioSave').mockImplementation(async (...args) => {
    if (args[1].step === 'level') await pending;
    return original(...args);
  });
  return release;
}

function pick(root: string, level: string) {
  return levelRoute(root).handle({
    req: {} as IncomingMessage,
    params: {},
    body: async () => ({ level }),
    identity: localIdentity(),
    hosted: false,
  });
}

it.each([
  ['auto', 'lead'],
  ['guide', 'auto'],
])(
  'applies %s to %s at turn completion with only committed upgrades',
  async (before, after) => {
    const root = product(before);
    const head = git(root, 'rev-parse', 'main');
    const release = holdSelection();
    let selection!: ReturnType<typeof pick>;
    const { turn } = fixtureEngine(root);
    await turn({ work: 'loop', page: 'brief' }, async () => {
      put(root, 'plan/brief.md', '## The idea\nWrite notes.\n');
      selection = pick(root, after);
      await expect.poll(async () => (await readAgentsFile(root))?.level).toBe(after);
      await expect.poll(() => effectiveLevel(root)).toBe(after === 'lead' ? 'lead' : 'guide');
    });
    expect(git(root, 'rev-parse', 'main')).toBe(head);
    expect(committedLevel(root)).toBe(before);
    release();
    expect((await selection).status).toBe(202);
    expect(committedLevel(root)).toBe(after);
    expect(git(root, 'show', '--format=', '--name-only', 'HEAD')).toBe('plan/agents.md');
    expect(git(root, 'show', '-s', '--format=%an <%ae>', 'HEAD')).toBe(
      'Person <person@example.test>',
    );
    const selected = git(root, 'rev-parse', 'main');
    await turn({ work: 'loop', page: 'brief' }, () => {});
    expect(git(root, 'rev-parse', 'main') === selected).toBe(after === 'lead');
  },
  30_000,
);

it('saves a hosted selection as that person and leaves unrelated staging and drafts alone', async () => {
  const root = product('guide');
  put(root, 'feature.txt', 'unrelated');
  git(root, 'add', 'feature.txt');
  const answer = await levelRoute(root).handle({
    req: {} as IncomingMessage,
    params: {},
    body: async () => ({ level: 'auto' }),
    hosted: true,
    identity: {
      viewer: { name: 'Alice', email: 'alice@example.test', role: 'owner', rights: ['settings'] },
    },
  });
  expect(answer.status).toBe(202);
  expect(git(root, 'show', '-s', '--format=%an <%ae>', 'HEAD')).toBe('Alice <alice@example.test>');
  expect(git(root, 'diff', '--cached', '--name-only')).toBe('feature.txt');
});

it('reads pending limits from main rather than a change worktree, including a damaged draft', () => {
  const root = product('auto');
  const tree = `${root}/.ape/change`;
  git(root, 'worktree', 'add', '-qb', 'change/C-001-level', tree);
  put(tree, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: lead\n---\n');
  expect(effectiveLevel(tree)).toBe('auto');
  put(root, 'plan/agents.md', 'damaged');
  expect(effectiveLevel(tree)).toBe('guide');
});

it("commits the person's downgrade while the turn is still running", async () => {
  const root = product('auto');
  const { turn } = fixtureEngine(root);
  await turn({ work: 'loop', page: 'brief' }, async () => {
    expect((await pick(root, 'lead')).status).toBe(202);
    expect(committedLevel(root)).toBe('lead');
    put(root, 'plan/brief.md', '## The idea\nStill a draft.\n');
  });
  expect(git(root, 'show', '--format=', '--name-only', 'HEAD')).toBe('plan/agents.md');
});

it("tells the studio's cache the level and the unsaved files changed, from both level doors", async () => {
  const seen: string[] = [];
  const off = onFactsChanged((facts) => seen.push(facts.join('+')));
  try {
    const root = product('guide');
    expect((await pick(root, 'lead')).status).toBe(202);
    // The working file first, then the save (its level step, then every save's unsaved files).
    expect(seen).toEqual(['levels+unsaved', 'levels', 'unsaved']);
    seen.length = 0;
    const answer = await agentsRoute(root).handle({
      body: async () => ({ role: 'coding', agent: 'codex' }),
    } as never);
    expect(answer.status).toBe(202);
    expect(seen).toEqual(['levels+unsaved']);
  } finally {
    off();
  }
}, 30_000);

it('keeps Never ask only with Autopilot: on, in effect once saved, and cleared by a lower level', async () => {
  const root = product('auto');
  const choose = (body: Record<string, unknown>) =>
    levelRoute(root).handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => body,
      identity: localIdentity(),
      hosted: false,
    });
  expect(effectiveNeverAsk(root)).toBe(false);
  expect((await choose({ level: 'auto', neverAsk: true })).status).toBe(202);
  expect((await readAgentsFile(root))?.neverAsk).toBe(true);
  expect(effectiveNeverAsk(root)).toBe(true);
  // Choosing Autopilot again without the setting keeps it.
  expect((await choose({ level: 'auto' })).status).toBe(202);
  expect(effectiveNeverAsk(root)).toBe(true);
  // A lower level clears it, so Autopilot comes back with it off.
  expect((await choose({ level: 'guide' })).status).toBe(202);
  expect((await readAgentsFile(root))?.neverAsk).toBeUndefined();
  expect((await choose({ level: 'auto' })).status).toBe(202);
  expect(effectiveNeverAsk(root)).toBe(false);
  // Never ask with another level is never written.
  expect((await choose({ level: 'review', neverAsk: true })).status).toBe(202);
  expect((await readAgentsFile(root))?.neverAsk).toBeUndefined();
}, 60_000);
