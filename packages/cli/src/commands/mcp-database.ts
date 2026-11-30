import { createOrm, type EntityManager } from '@buffcore/db';

type Open = (url: string) => Promise<{ em: EntityManager }>;

const UNREACHABLE = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'ECONNRESET',
  'EHOSTUNREACH',
]);

/** The address a database URL names, without its user or password. */
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return 'DATABASE_URL';
  }
};

/**
 * The development database, opened on the first tool that needs it (so `ape mcp` starts without
 * Docker). A tool that can't reach it gets a clear answer instead of an error; the next call
 * tries again.
 */
export function lazyDatabase(url: string, open: Open = (u) => createOrm({ url: u, entities: [] })) {
  let orm: Promise<{ em: EntityManager }> | undefined;
  return async <T>(use: (em: EntityManager) => Promise<T>): Promise<T | string> => {
    try {
      orm ??= open(url).catch((error: unknown) => {
        orm = undefined;
        throw error;
      });
      return await use((await orm).em.fork());
    } catch (error) {
      if (!UNREACHABLE.has((error as { code?: string }).code ?? '')) throw error;
      return `The development database at ${hostOf(url)} isn't reachable. Start the development services (pnpm services:up, or ape dev) and try again.`;
    }
  };
}
