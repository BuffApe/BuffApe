// Pages kept in the product's Redis, under `<prefix>content:<release>:` (contract 3), so every API
// process and the worker share them, and a deploy starts clean. Each tag is a set of the page keys
// carrying it. Both writes are one Lua call each, so a clear and a keep never interleave.
import type { App, PageHtml } from '@buffcore/server';

/** A kept page: what the page door sends. */
export interface PageEntry {
  status: number;
  html: string;
  headers: Readonly<Record<string, string>>;
  /** Its type, when it isn't HTML (the sitemap's XML). */
  type?: PageHtml['type'];
}

/** A read: the kept page, if any, and the clear count it was read at (for `set`). */
export interface StoreRead {
  entry: PageEntry | null;
  stamp: string;
}

export interface PageStore {
  get(key: string): Promise<StoreRead>;
  /** Keep a page under its tags, unless a clear came since `stamp` was read. */
  set(
    key: string,
    entry: PageEntry,
    tags: readonly string[],
    seconds: number,
    stamp: string,
  ): Promise<void>;
  /** Drop every page carrying any of the tags. */
  clear(tags: readonly string[]): Promise<void>;
}

/**
 * Keep the page and add it to its tags' sets, only while the clear count is the one read before
 * rendering: a clear that came meanwhile wins. KEYS: the count, the page, its tags. ARGV: the
 * count read, the page, its seconds, its tags' seconds.
 */
const SET = `
if (redis.call('get', KEYS[1]) or '0') ~= ARGV[1] then return 0 end
redis.call('set', KEYS[2], ARGV[2], 'EX', ARGV[3])
for i = 3, #KEYS do
  redis.call('sadd', KEYS[i], KEYS[2])
  redis.call('expire', KEYS[i], ARGV[4])
end
return 1`;

/**
 * Count the clear first (a page rendered before it can no longer be kept), then drop each tag's
 * pages and the tag, all at once. KEYS: the count, the tags.
 */
const CLEAR = `
redis.call('incr', KEYS[1])
for i = 2, #KEYS do
  local pages = redis.call('smembers', KEYS[i])
  for j = 1, #pages, 500 do
    redis.call('del', unpack(pages, j, math.min(j + 499, #pages)))
  end
  redis.call('del', KEYS[i])
end
return 1`;

/** How long a tag's set lasts past its newest page: the longest a page is kept. */
const TAG_SECONDS = 60 * 60;

export function redisPageStore(redis: App['redis'], base: string): PageStore {
  const count = `${base}clears`;
  const tagKey = (tag: string) => `${base}tag:${tag}`;
  return {
    async get(key) {
      const [stamp, value] = await redis.mget(count, `${base}${key}`);
      return { entry: value ? (JSON.parse(value) as PageEntry) : null, stamp: stamp ?? '0' };
    },
    async set(key, entry, tags, seconds, stamp) {
      const keys = [count, `${base}${key}`, ...tags.map(tagKey)];
      await redis.eval(
        SET,
        keys.length,
        ...keys,
        stamp,
        JSON.stringify(entry),
        seconds,
        Math.max(seconds, TAG_SECONDS),
      );
    },
    async clear(tags) {
      const keys = [count, ...tags.map(tagKey)];
      await redis.eval(CLEAR, keys.length, ...keys);
    },
  };
}
