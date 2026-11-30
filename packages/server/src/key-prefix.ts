/**
 * An app's Redis key prefix, when it doesn't pass its own: `<product>:` on its default database,
 * and `<product>:<database>:` on any other, so checkouts sharing one Redis (agents' worktrees, a
 * scratch database) never take each other's sessions or heartbeats. The default database is
 * the one named like its user, as every `.env.example` sets it up (`buffcore` for `buffcore`,
 * `acme` for `acme`), so the running development data keeps its keys. Production always
 * uses `<product>:` (it has its own Redis).
 * Tests pass their own prefix.
 */
export function defaultKeyPrefix(
  product: string,
  env: { DATABASE_URL: string; APE_ENV: string },
): string {
  if (env.APE_ENV === 'production') return `${product}:`;
  const url = new URL(env.DATABASE_URL);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  return !database || database === decodeURIComponent(url.username)
    ? `${product}:`
    : `${product}:${database}:`;
}
