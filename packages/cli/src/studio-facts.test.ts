import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatStore } from './commands/ui/chat/store.ts';
import { ChatSummaries } from './commands/ui/chat/summaries.ts';
import { FactsCache, FactsCaches, Latest, Shared } from './commands/ui/studio-facts.ts';
import { type Slow, unknownWhenStale } from './commands/ui/studio-slow.ts';

const never = () => new Promise<never>(() => {});

afterEach(() => {
  vi.useRealTimers();
});

/** A clock the test moves, and readers whose answers and failures it controls. */
function setup() {
  let clock = 1_000_000;
  const read = { work: vi.fn(async () => 'w1'), levels: vi.fn(async () => 'l1') };
  const cache = new FactsCache<{ work: string; levels: string }>(
    read,
    { work: (value) => value !== 'unknown' },
    { now: () => clock, ttlMs: 3000, firstWaitMs: 2000 },
  );
  return { read, cache, move: (ms: number) => (clock += ms) };
}

describe('FactsCache', () => {
  it('joins one refresh for a burst of requests and answers from it within the TTL', async () => {
    const { read, cache, move } = setup();
    const burst = await Promise.all(Array.from({ length: 10 }, () => cache.read()));
    expect(read.work).toHaveBeenCalledTimes(1);
    expect(burst[0]?.facts).toEqual({ work: 'w1', levels: 'l1' });
    move(1000);
    await Promise.all(Array.from({ length: 10 }, () => cache.read()));
    expect(read.work).toHaveBeenCalledTimes(1);
  });

  it('answers the first request after its budget without the facts, and never twice in parallel', async () => {
    vi.useFakeTimers();
    let finish: (value: string) => void = () => {};
    const slow = vi.fn(() => new Promise<string>((done) => (finish = done)));
    const cache = new FactsCache<{ work: string }>({ work: slow }, {}, { firstWaitMs: 2000 });
    const first = cache.read();
    const second = cache.read();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await first).facts).toEqual({});
    expect((await second).facts).toEqual({});
    expect(slow).toHaveBeenCalledTimes(1);
    finish('late');
    await vi.advanceTimersByTimeAsync(10);
    expect((await cache.read()).facts).toEqual({ work: 'late' });
  });

  it('marks a fact stale when its refresh fails and keeps the last good value', async () => {
    const { read, cache, move } = setup();
    await cache.read();
    read.work.mockRejectedValue(new Error('git'));
    move(10_000);
    const failing = await cache.read();
    // The failing read runs behind this answer; the next one shows its mark.
    await Promise.resolve();
    await new Promise((done) => setTimeout(done, 5));
    const after = await cache.read();
    expect(failing.facts.work).toBe('w1');
    expect(after.facts.work).toBe('w1');
    expect(after.stale.map((entry) => entry.fact)).toEqual(['work']);
    expect(after.stale[0]?.ageSeconds).toBe(10);
  });

  it('marks a failed read stale at once, not only when it is old, until a read answers', async () => {
    const { read, cache, move } = setup();
    await cache.read();
    read.work.mockRejectedValue(new Error('git'));
    move(3000);
    await cache.read();
    await new Promise((done) => setTimeout(done, 5));
    const failed = await cache.read();
    // Three seconds old is within twice the interval: only the failure marks it.
    expect(failed.stale).toEqual([{ fact: 'work', ageSeconds: 3 }]);
    read.work.mockResolvedValue('w2');
    move(3000);
    await cache.read();
    await new Promise((done) => setTimeout(done, 5));
    expect((await cache.read()).stale).toEqual([]);
  });

  it('keeps the last good value when a read comes back unknown, until a later read answers', async () => {
    const { read, cache, move } = setup();
    await cache.read();
    read.work.mockResolvedValue('unknown');
    move(5000);
    await cache.read();
    await new Promise((done) => setTimeout(done, 5));
    expect((await cache.read()).facts.work).toBe('w1');
    read.work.mockResolvedValue('w2');
    move(5000);
    await cache.read();
    await new Promise((done) => setTimeout(done, 5));
    const fresh = await cache.read();
    expect(fresh.facts.work).toBe('w2');
    expect(fresh.stale).toEqual([]);
  });

  it('waits twice a slow refresh before starting another, and holds few viewers', async () => {
    let clock = 0;
    const read = vi.fn(async () => {
      clock += 4000;
      return 1;
    });
    const cache = new FactsCache<{ n: number }>({ n: read }, {}, { now: () => clock });
    await cache.read();
    clock += 5000;
    await cache.read();
    expect(read).toHaveBeenCalledTimes(1);
    clock += 4000;
    await cache.read();
    await new Promise((done) => setTimeout(done, 5));
    expect(read).toHaveBeenCalledTimes(2);

    const caches = new FactsCaches<{ n: number }>(2);
    const make = () => new FactsCache<{ n: number }>({ n: read });
    const a = caches.for('a', make);
    expect(caches.for('a', make)).toBe(a);
    caches.for('b', make);
    caches.for('c', make);
    expect(caches.for('a', make)).not.toBe(a);
  });
});

describe('FactsCache expire', () => {
  it('serves no value for an expired fact, reads it fresh once, and leaves the others', async () => {
    const { read, cache } = setup();
    await cache.read();
    read.levels.mockResolvedValue('l2');
    cache.expire('levels');
    const next = await cache.read();
    expect(next.facts).toEqual({ work: 'w1', levels: 'l2' });
    expect(read.levels).toHaveBeenCalledTimes(2);
    expect(read.work).toHaveBeenCalledTimes(1);
    expect(next.stale).toEqual([]);
  });

  it('shows an expired fact whose read fails as absent, never as its old value', async () => {
    const { read, cache } = setup();
    await cache.read();
    read.levels.mockRejectedValue(new Error('git'));
    cache.expire('levels');
    expect((await cache.read()).facts).toEqual({ work: 'w1' });
  });

  it('ignores the answer of a read that began before the expiry', async () => {
    let finish: (value: string) => void = () => {};
    const levels = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(async () => 'l1')
      .mockImplementationOnce(() => new Promise<string>((done) => (finish = done)));
    let clock = 0;
    const cache = new FactsCache<{ levels: string }>({ levels }, {}, { now: () => clock });
    await cache.read();
    clock = 4000;
    await cache.read();
    cache.expire('levels');
    levels.mockResolvedValue('l3');
    expect((await cache.read()).facts.levels).toBe('l3');
    finish('old');
    await new Promise((done) => setTimeout(done, 5));
    expect((await cache.read()).facts.levels).toBe('l3');
  });

  it('makes one request wait for a read that does not answer, and the next ones not', async () => {
    vi.useFakeTimers();
    const { read, cache } = setup();
    await cache.read();
    read.levels.mockImplementation(() => new Promise<string>(() => {}));
    cache.expire('levels');
    const first = cache.read();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await first).facts).toEqual({ work: 'w1' });
    expect((await cache.read()).facts).toEqual({ work: 'w1' });
  });

  it('is told through FactsCaches for every viewer', async () => {
    const caches = new FactsCaches<{ n: number }>();
    let n = 0;
    const make = () => new FactsCache<{ n: number }>({ n: async () => ++n });
    const [a, b] = [caches.for('a', make), caches.for('b', make)];
    await Promise.all([a.read(), b.read()]);
    caches.expire('n');
    const [x, y] = await Promise.all([a.read(), b.read()]);
    expect([x.facts.n, y.facts.n]).toEqual([3, 4]);
  });

  it('ages on a monotonic clock by default, not on the wall clock', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const read = vi.fn(async () => 1);
    const cache = new FactsCache<{ n: number }>({ n: read });
    await cache.read();
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(3500);
    await cache.read();
    await new Promise((done) => setTimeout(done, 5));
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('Shared', () => {
  it('joins a running read and one made within the TTL, reads again after it, and keeps no failure', async () => {
    let clock = 0;
    const shared = new Shared({ now: () => clock, ttlMs: 3000 });
    const run = vi.fn(async () => clock);
    const burst = await Promise.all([shared.read('k', run), shared.read('k', run)]);
    expect(burst).toEqual([0, 0]);
    clock = 2000;
    expect(await shared.read('k', run)).toBe(0);
    expect(run).toHaveBeenCalledTimes(1);
    clock = 3500;
    expect(await shared.read('k', run)).toBe(3500);
    expect(run).toHaveBeenCalledTimes(2);
    const fail = vi.fn(async () => {
      throw new Error('git');
    });
    await expect(shared.read('bad', fail)).rejects.toThrow('git');
    await expect(shared.read('bad', fail)).rejects.toThrow('git');
    expect(fail).toHaveBeenCalledTimes(2);
  });
});

describe('Shared drop', () => {
  it('forgets the reads under a prefix: the next ask runs again, others stay joined', async () => {
    const shared = new Shared({ now: () => 0, ttlMs: 3000 });
    const run = vi.fn(async () => 'x');
    await shared.read('levels:true', run);
    await shared.read('release', run);
    shared.drop('levels:');
    await shared.read('levels:true', run);
    await shared.read('release', run);
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe('Latest', () => {
  it('runs once for an input, answers later asks from it and the fallback on its first wait', async () => {
    vi.useFakeTimers();
    let clock = 0;
    let finish: (value: string) => void = () => {};
    const run = vi.fn(() => new Promise<string>((done) => (finish = done)));
    const later = new Latest({ now: () => clock, firstWaitMs: 2000 });
    const first = later.get('k', run, 'fallback');
    const again = later.get('k', run, 'fallback');
    await vi.advanceTimersByTimeAsync(2000);
    expect(await first).toBe('fallback');
    expect(await again).toBe('fallback');
    expect(run).toHaveBeenCalledTimes(1);
    finish('answer');
    await vi.advanceTimersByTimeAsync(1);
    expect(await later.get('k', run, 'fallback')).toBe('answer');
    expect(run).toHaveBeenCalledTimes(1);
    clock += 4000;
    const next = vi.fn(async () => 'newer');
    expect(await later.get('k', next, 'fallback')).toBe('answer');
    await vi.advanceTimersByTimeAsync(1);
    expect(await later.get('k', next, 'fallback')).toBe('newer');
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])
      await later.get(key, async () => key, '');
    // Only a few inputs are kept: the oldest was dropped, so it is computed again.
    const recomputed = vi.fn(async () => 'again');
    await later.get('k', recomputed, 'fallback');
    expect(recomputed).toHaveBeenCalledTimes(1);
  });
});

describe('ChatSummaries', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('reads a chat only when its file changed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'buffcore-chats-'));
    roots.push(root);
    const ids = Array.from(
      { length: 5 },
      (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    );
    const write = (id: string, state: string, text = 'hello') => {
      mkdirSync(join(root, '.ape', 'chats', id), { recursive: true });
      const messages = [{ from: 'you', text, at: '2026-11-03T12:00:00.000Z' }];
      const chat = {
        id,
        title: id.slice(-3),
        work: 'coding',
        page: '',
        agent: 'claude',
        state,
        messages,
      };
      writeFileSync(join(root, '.ape', 'chats', id, 'chat.json'), JSON.stringify(chat));
    };
    for (const id of ids) write(id, 'idle');
    mkdirSync(join(root, '.ape', 'chats', 'not-a-chat'), { recursive: true });
    writeFileSync(join(root, '.ape', 'chats', ids[4] as string, 'extra'), '');
    const summaries = new ChatSummaries(root, new ChatStore(root));
    expect(await summaries.read()).toHaveLength(5);
    expect(summaries.reads).toBe(5);
    await summaries.read();
    expect(summaries.reads).toBe(5);
    write(ids[0] as string, 'idle', 'changed text');
    const now = new Date(Date.now() + 5000);
    utimesSync(join(root, '.ape', 'chats', ids[0] as string, 'chat.json'), now, now);
    const entries = await summaries.read();
    expect(summaries.reads).toBe(6);
    expect(entries.find((entry) => entry.id === ids[0])?.stored?.state).toBeUndefined();
    // A record that is not that chat is left out, as the store leaves it out.
    writeFileSync(join(root, '.ape', 'chats', ids[1] as string, 'chat.json'), '{"id":"x"}');
    expect(await summaries.read()).toHaveLength(4);
  });
});

describe('FactsCache while a page polls (SFX)', () => {
  const choice = {
    step: 'brief' as const,
    agent: 'claude',
    by: 'owner@example.test',
    at: '2026-12-09T12:00:00.000Z',
    commit: 'a'.repeat(40),
  };
  const value: Slow['work'] = {
    work: {
      worktrees: [],
      clashes: [],
      merging: null,
      autopilotMergeHeld: false,
      autopilot: [choice],
    },
    plan: { brief: null, milestones: [], changes: [], journeys: [], brand: null } as never,
  };
  const cacheOf = (work: () => Promise<Slow['work']>) =>
    new FactsCache<Pick<Slow, 'work'>>({ work }, { work: (read) => read.work !== undefined });
  const shown = async (cache: ReturnType<typeof cacheOf>) => {
    const { facts, stale } = await cache.read();
    return unknownWhenStale(facts, stale).work?.work;
  };

  it.each([1900, 2000])(
    'never drops the Autopilot choices: polls 5 s apart, a %i ms Git read, a page coming back',
    async (readMs) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      const cache = cacheOf(() => new Promise((done) => setTimeout(() => done(value), readMs)));
      const seen: (number | undefined)[] = [];
      const poll = async () => {
        const answer = shown(cache);
        await vi.advanceTimersByTimeAsync(2000);
        seen.push((await answer)?.autopilot?.length);
        await vi.advanceTimersByTimeAsync(3000);
      };
      for (let i = 0; i < 12; i++) await poll();
      // The page was away a minute (hidden, no polls), then comes back.
      await vi.advanceTimersByTimeAsync(60_000);
      for (let i = 0; i < 4; i++) await poll();
      expect(seen).toEqual(Array.from({ length: 16 }, () => 1));
    },
  );

  it('still answers stale work unknown when the refresh outlasts the wait, and waits once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let reads = 0;
    const cache = cacheOf(() => (++reads === 1 ? Promise.resolve(value) : never()));
    expect((await shown(cache))?.autopilot).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    const back = cache.read();
    await vi.advanceTimersByTimeAsync(2000);
    const { facts, stale } = await back;
    // Stale work fails what it failed before: no worktrees, merges or merge hold, never the old.
    expect(stale.map((entry) => entry.fact)).toEqual(['work']);
    expect(unknownWhenStale(facts, stale).work?.work).toBeUndefined();
    let answered = false;
    void cache.read().then(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(answered).toBe(true);
    expect(reads).toBe(2);
  });
});
