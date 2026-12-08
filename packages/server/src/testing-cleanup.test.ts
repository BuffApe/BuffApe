import { migrateUp } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import type { FastifyInstance } from 'fastify';
import { Command, type Redis } from 'ioredis';
import { beforeEach, expect, it, vi } from 'vitest';
import { type App, createApp } from './app.ts';
import { createServer } from './server.ts';
import { createTestApp } from './testing.ts';

vi.mock('@buffcore/db', async (original) => ({
  ...(await original<typeof import('@buffcore/db')>()),
  migrateUp: vi.fn(),
}));
vi.mock('@buffcore/db/testing', async (original) => ({
  ...(await original<typeof import('@buffcore/db/testing')>()),
  createTestDatabase: vi.fn(),
}));
vi.mock('./app.ts', () => ({ BUFFCORE_VERSION: '0.8.0', createApp: vi.fn() }));
vi.mock('./server.ts', () => ({ createServer: vi.fn() }));

const drop = vi.fn();
const close = vi.fn();
const disconnect = vi.fn();
const serverClose = vi.fn();
const ready = vi.fn();
const send = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  const app = {
    keyPrefix: 'test:cleanup:',
    redis: { sendCommand: send, duplicate: vi.fn(), disconnect } as unknown as Redis,
    orm: { em: { fork: vi.fn() } },
    migrationSets: () => [],
    close,
  } as unknown as App;
  vi.mocked(createTestDatabase).mockResolvedValue({
    url: 'postgres://localhost/test_cleanup',
    drop,
  });
  vi.mocked(createApp).mockResolvedValue(app);
  vi.mocked(createServer).mockResolvedValue({
    ready,
    close: serverClose,
  } as unknown as FastifyInstance);
});

it.each(['app', 'migration', 'server', 'ready'])(
  'cleans up after %s setup fails, keeping the setup error',
  async (stage) => {
    const error = new Error(`${stage} failed`);
    if (stage === 'app') vi.mocked(createApp).mockRejectedValueOnce(error);
    if (stage === 'migration') vi.mocked(migrateUp).mockRejectedValueOnce(error);
    if (stage === 'server') vi.mocked(createServer).mockRejectedValueOnce(error);
    if (stage === 'ready') ready.mockRejectedValueOnce(error);
    close.mockRejectedValueOnce(new Error('close failed too'));
    await expect(createTestApp({ modules: [] })).rejects.toBe(error);
    expect(drop).toHaveBeenCalledOnce();
    if (stage !== 'app') {
      expect(close).toHaveBeenCalledOnce();
      expect(disconnect).toHaveBeenCalledOnce();
    }
    if (stage === 'ready') expect(serverClose).toHaveBeenCalledOnce();
  },
);

it.each(['server', 'ready'])(
  'runs the close step after %s setup fails, before the database drops',
  async (stage) => {
    const error = new Error(`${stage} failed`);
    if (stage === 'server') vi.mocked(createServer).mockRejectedValueOnce(error);
    if (stage === 'ready') ready.mockRejectedValueOnce(error);
    const order: string[] = [];
    const closeMore = vi.fn(async () => {
      order.push('close step');
      throw new Error('close step failed too');
    });
    drop.mockImplementationOnce(async () => {
      order.push('drop');
    });
    await expect(createTestApp({ modules: [], close: closeMore })).rejects.toBe(error);
    expect(closeMore).toHaveBeenCalledOnce();
    expect(order).toEqual(['close step', 'drop']);
    expect(close).toHaveBeenCalledOnce();
  },
);

it.each(['server', 'redis', 'app', 'disconnect'])(
  'still drops the database if %s cleanup fails',
  async (stage) => {
    const t = await createTestApp({ modules: [] });
    const error = new Error(`${stage} cleanup failed`);
    if (stage === 'server') serverClose.mockRejectedValueOnce(error);
    if (stage === 'app') close.mockRejectedValueOnce(error);
    if (stage === 'disconnect')
      disconnect.mockImplementationOnce(() => {
        throw error;
      });
    if (stage === 'redis') {
      await t.app.redis.sendCommand(new Command('set', [`${t.app.keyPrefix}key`, 'yes']));
      send.mockRejectedValueOnce(error);
    }
    await expect(t.close()).rejects.toBe(error);
    expect(close).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(drop).toHaveBeenCalledOnce();
  },
);
