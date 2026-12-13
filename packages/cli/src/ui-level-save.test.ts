import type { IncomingMessage } from 'node:http';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import {
  committedLevel,
  effectiveLevel,
  effectiveNeverAsk,
  readAgentsFile,
} from './commands/agents-file.ts';
import { agentsRoute } from './commands/ui/agents-route.ts';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import { freshRoutes } from './commands/ui/chat/fresh-routes.ts';
import { localIdentity } from './commands/ui/host.ts';
import { levelRoute } from './commands/ui/level-route.ts';
import { onFactsChanged } from './commands/ui/merge-events.ts';
import * as saves from './commands/ui/save-route.ts';
import { clearProducts, fixtureEngine, git, product, put } from './test/autopilot-fixture.ts';
import { fakeAgent } from './test/fresh-fixture.ts';

afterAll(clearProducts);
afterEach(() => vi.restoreAllMocks());

function holdSelection() {
  let release!: () => void;
  const pending = new Promise<void>((done) => {
    release = done;
  });
  const original = saves.studioSave;
  // Held inside the save lock, once the working file holds the selection.
  vi.spyOn(saves, 'studioSave').mockImplementation((root, body, viewer, auto, options = {}) =>
    original(root, body, viewer, auto, {
      ...options,
      write: async () => {
        await options.write?.();
        if (body.step === 'level') await pending;
      },
    }),
  );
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
    // Under the save lock, which tells the cache the unsaved files again as it ends.
    expect(seen).toEqual(['levels+unsaved', 'unsaved']);
  } finally {
    off();
  }
}, 30_000);

it('keeps Never ask at every level: on by default, set by the press, kept by a level change', async () => {
  const root = product('auto');
  const choose = (body: Record<string, unknown>) =>
    levelRoute(root).handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => body,
      identity: localIdentity(),
      hosted: false,
    });
  // A file that never named it is on, once main and the working copy both read.
  expect((await readAgentsFile(root))?.neverAsk).toBeUndefined();
  expect(effectiveNeverAsk(root)).toBe(true);
  // A level change writes it out as it was, below Autopilot too.
  expect((await choose({ level: 'guide' })).status).toBe(202);
  expect(await readAgentsFile(root)).toMatchObject({ level: 'guide', neverAsk: true });
  expect(effectiveNeverAsk(root)).toBe(true);
  // The switch's press turns it off with the level shown, and a level change keeps it off.
  expect((await choose({ level: 'guide', neverAsk: false })).status).toBe(202);
  expect(await readAgentsFile(root)).toMatchObject({ level: 'guide', neverAsk: false });
  expect(effectiveNeverAsk(root)).toBe(false);
  // A draft that lost its `false` (a turn rewrote the file) never turns it on: main says off.
  put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
  expect((await choose({ level: 'review' })).status).toBe(202);
  expect(await readAgentsFile(root)).toMatchObject({ level: 'review', neverAsk: false });
  expect(effectiveNeverAsk(root)).toBe(false);
  expect((await choose({ level: 'auto' })).status).toBe(202);
  expect(await readAgentsFile(root)).toMatchObject({ level: 'auto', neverAsk: false });
  expect(effectiveNeverAsk(root)).toBe(false);
  // Pressed again below Autopilot, it is on there and stays on through another level.
  expect((await choose({ level: 'review', neverAsk: true })).status).toBe(202);
  expect(effectiveNeverAsk(root)).toBe(true);
  expect((await choose({ level: 'lead' })).status).toBe(202);
  expect(await readAgentsFile(root)).toMatchObject({ level: 'lead', neverAsk: true });
  expect(effectiveNeverAsk(root)).toBe(true);
  expect(git(root, 'show', 'HEAD:plan/agents.md')).toContain('neverAsk: true');
}, 60_000);

it('a second save while the first commits is refused as busy and leaves the working file alone', async () => {
  const root = product('auto');
  const choose = (body: Record<string, unknown>) =>
    levelRoute(root).handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => body,
      identity: localIdentity(),
      hosted: false,
    });
  let release!: () => void;
  const held = new Promise<void>((done) => {
    release = done;
  });
  let reached!: () => void;
  const committing = new Promise<void>((done) => {
    reached = done;
  });
  const original = saves.studioSave;
  // The first save stops after it staged its tree, just before its commit.
  vi.spyOn(saves, 'studioSave').mockImplementationOnce((target, body, viewer, auto, options = {}) =>
    original(target, body, viewer, auto, {
      ...options,
      review: async () => {
        reached();
        await held;
      },
    }),
  );
  const first = choose({ level: 'auto', neverAsk: true });
  await committing;
  const second = await choose({ level: 'auto', neverAsk: false });
  release();
  const answer = await first;
  expect(second.status).toBe(409);
  expect(second.body).not.toHaveProperty('commit');
  expect((await readAgentsFile(root))?.neverAsk).toBe(true);
  expect(answer.status).toBe(202);
  expect(answer.body).toMatchObject({ ok: true });
  expect(git(root, 'show', 'HEAD:plan/agents.md')).toContain('neverAsk: true');
  expect(git(root, 'status', '--porcelain', '--', 'plan/agents.md')).toBe('');
}, 60_000);

it('the review setting waits for no level save: refused as busy, it leaves the file alone', async () => {
  const root = product('auto');
  const review = freshRoutes(new FreshLooks(root, fakeAgent().start, vi.fn()), root).find(
    (route) => route.path === '/api/agents/review',
  );
  let release!: () => void;
  const held = new Promise<void>((done) => {
    release = done;
  });
  let reached!: () => void;
  const committing = new Promise<void>((done) => {
    reached = done;
  });
  const original = saves.studioSave;
  vi.spyOn(saves, 'studioSave').mockImplementationOnce((target, body, viewer, auto, options = {}) =>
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
  const before = await readAgentsFile(root);
  const turnedOff = await review?.handle({
    params: {},
    body: async () => ({ on: false }),
  } as never);
  expect(turnedOff).toMatchObject({ status: 409, body: { ok: false } });
  expect(await readAgentsFile(root)).toEqual(before);
  release();
  expect(await level).toMatchObject({ status: 202, body: { ok: true } });
  expect(git(root, 'status', '--porcelain', '--', 'plan/agents.md')).toBe('');
  // Once the level save is done, the setting goes.
  expect(
    await review?.handle({ params: {}, body: async () => ({ on: false }) } as never),
  ).toMatchObject({ status: 202 });
  expect((await readAgentsFile(root))?.review).toBe(false);
}, 60_000);
