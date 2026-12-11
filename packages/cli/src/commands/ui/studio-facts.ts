// The studio's slow facts (worktrees, plan, release proof, levels) answer from a cache that one
// refresh fills off the request path (HOT93). A request waits for Git only when the cache's facts
// would all answer stale by age (the first start, a page coming back to an idle cache) and after a
// save of the level or the files (`expire`); a fact that cannot be read keeps its last good value,
// marked stale.

export interface FactsOptions {
  /** How long a read is fresh; a refresh also waits twice the last refresh's own duration. */
  ttlMs?: number;
  /** How long the first request waits for the first refresh before answering without it. */
  firstWaitMs?: number;
  /** A monotonic clock in milliseconds: a wall clock set back would stop refreshes and ages. */
  now?: () => number;
}

const monotonic = () => performance.now();

/** How long a steady fact keeps its last good value: 30 s, or two refresh cycles when longer. */
export const STEADY_MS = 30_000;

export interface Stale<K> {
  fact: K;
  ageSeconds: number;
}

type Readers<T> = { [K in keyof T]-?: () => Promise<T[K]> };

/** One refresh at a time: a retry, a second tab or a burst of requests joins the running one. */
export class FactsCache<T extends Record<string, unknown>> {
  private values: Partial<T> = {};
  private readonly good: Partial<Record<keyof T, number>> = {};
  private readonly failed = new Set<keyof T>();
  // A fact dropped by `expire` is read again by the next request, which waits for that read.
  private readonly pending = new Set<keyof T>();
  private readonly settling = new Map<keyof T, Promise<void>>();
  private readonly generation: Partial<Record<keyof T, number>> = {};
  private running: Promise<void> | undefined;
  private started = -Infinity;
  private finished = -Infinity;
  private took = 0;
  private readonly ttl: number;
  private readonly firstWait: number;
  private readonly steady: readonly (keyof T)[];
  private readonly now: () => number;

  private readonly readers: Readers<T>;
  private readonly answered: Partial<{ [K in keyof T]: (value: T[K]) => boolean }>;

  constructor(
    readers: Readers<T>,
    /** Whether a read value is a real answer (a read that returns "unknown" keeps the last good). */
    answered: Partial<{ [K in keyof T]: (value: T[K]) => boolean }> = {},
    { ttlMs = 3000, firstWaitMs = 2000, now = monotonic }: FactsOptions = {},
    /** The facts that keep their last good value, unlisted, for the bound after a failed or slow read. */
    steady: readonly (keyof T)[] = [],
  ) {
    this.readers = readers;
    this.answered = answered;
    this.ttl = ttlMs;
    this.firstWait = firstWaitMs;
    this.steady = steady;
    this.now = now;
  }

  /** One fact's read; its answer is dropped when the fact was expired while the read ran. */
  private async readKey(key: keyof T): Promise<void> {
    const generation = this.generation[key] ?? 0;
    const current = () => (this.generation[key] ?? 0) === generation;
    try {
      const value = await this.readers[key]();
      if (this.answered[key]?.(value) === false) throw new Error('unanswered');
      if (!current()) return;
      this.values[key] = value;
      this.good[key] = this.now();
      this.failed.delete(key);
    } catch {
      // The last good value stays; it is shown as stale until a read answers.
      if (current()) this.failed.add(key);
    }
  }

  private refresh(): Promise<void> {
    this.running ??= (async () => {
      const started = this.now();
      this.started = started;
      await Promise.all((Object.keys(this.readers) as (keyof T)[]).map((key) => this.readKey(key)));
      this.took = this.now() - started;
      this.finished = this.now();
    })().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /**
   * Drops facts the studio itself just changed (a level or planning save): no value, good or old,
   * is served for them again. The next request reads them fresh and waits a moment for it; a read
   * that began before is ignored when it ends. They read as unknown until then, never as before.
   */
  expire(...facts: (keyof T)[]): void {
    for (const key of facts) {
      this.generation[key] = (this.generation[key] ?? 0) + 1;
      delete this.values[key];
      delete this.good[key];
      this.failed.delete(key);
      this.pending.add(key);
    }
  }

  /**
   * The facts as last read, and which are stale (served as unknown). A steady fact whose read failed
   * or is slow keeps its last good value, not listed, until that value is older than the bound.
   * Starts a refresh when the cache is old.
   */
  async read(): Promise<{ facts: Partial<T>; stale: Stale<keyof T>[] }> {
    const now = this.now();
    const interval = Math.max(this.ttl, 2 * this.took);
    const running = this.running ?? (now - this.finished >= interval ? this.refresh() : undefined);
    for (const key of this.pending) {
      const read: Promise<void> = this.readKey(key).finally(() => {
        if (this.settling.get(key) === read) this.settling.delete(key);
      });
      this.settling.set(key, read);
    }
    this.pending.clear();
    const waits = [...this.settling.values()];
    // An idle cache (no refresh within the stale bound: the first start, or viewers that stopped
    // polling and came back) would answer every fact stale, so a blinking Autopilot choice or level:
    // the request waits for the refresh instead, up to the first wait from its start. The bound
    // itself is not stretched, so a read that is late past the wait still answers stale, and stale
    // work never counts for a merge or the coding gate.
    const idle = now - this.finished > 2 * interval;
    if (running && idle && now - this.started < this.firstWait) waits.push(running);
    if (waits.length) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.all(waits),
        new Promise<void>((done) => {
          timer = setTimeout(done, this.firstWait);
          timer.unref?.();
        }),
      ]);
      clearTimeout(timer);
      // One request pays the wait; a read that is still running is not waited for again.
      this.settling.clear();
    }
    const at = this.now();
    const stale: Stale<keyof T>[] = [];
    for (const key of Object.keys(this.good) as (keyof T)[]) {
      const age = at - (this.good[key] ?? at);
      const held = this.steady.includes(key) && age <= Math.max(STEADY_MS, 2 * interval);
      if ((this.failed.has(key) || age > 2 * interval) && !held)
        stale.push({ fact: key, ageSeconds: Math.round(age / 1000) });
    }
    return { facts: { ...this.values }, stale };
  }
}

/** A few viewers' caches at most: the oldest goes first. */
export class FactsCaches<T extends Record<string, unknown>> {
  private readonly caches = new Map<string, FactsCache<T>>();
  private readonly limit: number;
  constructor(limit = 8) {
    this.limit = limit;
  }

  for(key: string, make: () => FactsCache<T>): FactsCache<T> {
    let cache = this.caches.get(key);
    if (cache) {
      this.caches.delete(key);
    } else {
      cache = make();
      if (this.caches.size >= this.limit) {
        const oldest = this.caches.keys().next().value;
        if (oldest !== undefined) this.caches.delete(oldest);
      }
    }
    this.caches.set(key, cache);
    return cache;
  }

  /** Every viewer's cache drops these facts (see `FactsCache.expire`). */
  expire(...facts: (keyof T)[]): void {
    for (const cache of this.caches.values()) cache.expire(...facts);
  }
}

/**
 * A derived answer that runs Git for its inputs (the request's own merge and prototype facts):
 * served from the last answer for the same inputs, refreshed by one run when it is older than the
 * TTL. Only the first ask for an input waits, up to a short budget, then answers `fallback`.
 */
export class Latest {
  private readonly entries = new Map<
    string,
    { value?: unknown; has: boolean; at: number; running?: Promise<void> }
  >();
  private readonly ttl: number;
  private readonly firstWait: number;
  private readonly now: () => number;

  constructor({ ttlMs = 3000, firstWaitMs = 2000, now = monotonic }: FactsOptions = {}) {
    this.ttl = ttlMs;
    this.firstWait = firstWaitMs;
    this.now = now;
  }

  async get<V>(key: string, compute: () => Promise<V>, fallback: V): Promise<V> {
    let entry = this.entries.get(key);
    if (entry) this.entries.delete(key);
    else entry = { has: false, at: -Infinity };
    this.entries.set(key, entry);
    if (this.entries.size > 8) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const mine = entry;
    if (!mine.running && this.now() - mine.at >= this.ttl) {
      mine.running = compute()
        .then((value) => {
          mine.value = value;
          mine.has = true;
        })
        .catch(() => undefined)
        .finally(() => {
          mine.at = this.now();
          mine.running = undefined;
        });
    }
    if (!mine.has && mine.running) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        mine.running,
        new Promise<void>((done) => {
          timer = setTimeout(done, this.firstWait);
          timer.unref?.();
        }),
      ]);
      clearTimeout(timer);
    }
    return mine.has ? (mine.value as V) : fallback;
  }
}

/**
 * A read every viewer's cache needs the same way: one that is running, or finished within the TTL,
 * is joined instead of run again, so the viewers share one Git round and each cache only derives
 * its own view. A failed read is not kept.
 */
export class Shared {
  private readonly entries = new Map<
    string,
    { at: number; done: boolean; run: Promise<unknown> }
  >();
  private readonly ttl: number;
  private readonly now: () => number;

  constructor({ ttlMs = 3000, now = monotonic }: FactsOptions = {}) {
    this.ttl = ttlMs;
    this.now = now;
  }

  /** Forgets the reads whose key starts with `prefix`: the next ask runs again, never joins one. */
  drop(prefix: string): void {
    for (const key of [...this.entries.keys()])
      if (key.startsWith(prefix)) this.entries.delete(key);
  }

  read<V>(key: string, run: () => Promise<V>): Promise<V> {
    const known = this.entries.get(key);
    if (known && (!known.done || this.now() - known.at < this.ttl)) return known.run as Promise<V>;
    const entry = { at: this.now(), done: false, run: Promise.resolve<unknown>(undefined) };
    entry.run = run().finally(() => {
      entry.at = this.now();
      entry.done = true;
    });
    entry.run.catch(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    this.entries.set(key, entry);
    return entry.run as Promise<V>;
  }
}
