// The heavy real snapshot tests draw in the same playground: one snapshot folder, one journal slot,
// one worktree lock. Each holds this lock first, so they run one at a time whatever vitest runs. The
// lock is a listening loopback port: the system gives it to one holder only, and frees it the moment
// the holder ends, however it ends, so there is no file to leave behind or take over.
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll } from 'vitest';

/** One port per playground, below the ephemeral ports Windows hands out (49152 and up). */
export function lockPort(root: string) {
  const hash = createHash('sha256').update(root.toLowerCase()).digest();
  return 41_000 + (hash.readUInt32BE(0) % 8_000);
}

function hold(port: number): Promise<Server | undefined> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) =>
      error.code === 'EADDRINUSE' ? resolve(undefined) : reject(error),
    );
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => resolve(server));
  });
}

/** Wait for the lock named `key`; the returned function releases it. */
async function take(key: string): Promise<() => Promise<void>> {
  const port = lockPort(key);
  let held = await hold(port);
  while (!held) {
    await delay(1000);
    held = await hold(port);
  }
  const server = held;
  return () => new Promise((done) => server.close(() => done()));
}

export async function playgroundRun<T>(root: string, work: () => Promise<T>): Promise<T> {
  const release = await take(root);
  try {
    return await work();
  } finally {
    await release();
  }
}

/**
 * The heavy Chromium suites (a dev server, a browser and hundreds of loads each) run one at a time,
 * each holding this lock for its whole file. Several at once on a four-core build box starved each
 * other and the tests beside them past their deadlines (a 3-second scene, a 30-second merge).
 * Call it inside the suite's describe, so a skipped suite waits for nothing.
 */
export function oneHeavyBrowserSuite() {
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await take('heavy-browser-suites');
  }, 30 * 60_000);
  afterAll(async () => {
    await release?.();
  });
}
