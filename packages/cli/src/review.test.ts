import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = { APE_ENV: 'development' };
const audits: unknown[] = [];
const ctxs: { actor: unknown }[] = [];
const close = vi.fn();

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => '/product',
  loadEnv: () => env,
  openApp: async () => ({
    ctx: (opts: { actor: unknown }) => {
      const ctx = {
        ...opts,
        app: {
          hooks: { call: async (_hook: string, _ctx: unknown, e: unknown) => audits.push(e) },
        },
      };
      ctxs.push(ctx);
      return ctx;
    },
    close,
  }),
}));

vi.mock('@buffcore/modules/content', () => ({
  listSets: vi.fn(async () => ({ items: [], nextCursor: null })),
  publishSet: vi.fn(async () => ({ title: 'M1 student player', state: 'published' })),
  sendBack: vi.fn(async () => ({ title: 'M1 student player', state: 'drafting' })),
}));

const { reviewDecide, reviewList, REVIEWER } = await import('./commands/review.ts');
const content = await import('@buffcore/modules/content');

beforeEach(() => {
  env.APE_ENV = 'development';
  audits.length = 0;
  ctxs.length = 0;
  vi.clearAllMocks();
});

describe('ape review', () => {
  it('approves as the coordinating agent, never as a person, and audits it', async () => {
    await reviewDecide('set-1', { action: 'approve', note: 'Matches the designs.' });
    expect(content.publishSet).toHaveBeenCalledWith(ctxs[0], 'set-1');
    expect(ctxs[0]?.actor).toEqual({ kind: 'agent', id: 'coordinator-agent' });
    expect(REVIEWER.kind).toBe('agent');
    expect(audits).toEqual([
      expect.objectContaining({
        action: 'content.publish_set',
        objectId: 'set-1',
        detail: { via: 'cli', note: 'Matches the designs.' },
      }),
    ]);
    expect(close).toHaveBeenCalled();
  });

  it('sends back with the note', async () => {
    await reviewDecide('set-1', { action: 'send-back', note: 'The phone bar overflows.' });
    expect(content.sendBack).toHaveBeenCalledWith(ctxs[0], 'set-1', 'The phone bar overflows.');
  });

  it('refuses outside development: production approvals stay human', async () => {
    env.APE_ENV = 'production';
    await expect(reviewDecide('set-1', { action: 'approve' })).rejects.toThrow(
      /only in development/,
    );
    expect(content.publishSet).not.toHaveBeenCalled();
  });

  it('prints the waiting sets and a decision as JSON, with exit codes', async () => {
    const printed = async (command: () => Promise<void>) => {
      const written: string[] = [];
      const write = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: string | Uint8Array) => written.push(String(chunk)) > 0);
      await command().finally(() => write.mockRestore());
      const code = Number(process.exitCode ?? 0);
      process.exitCode = undefined;
      return { out: JSON.parse(written.join('')), code };
    };
    expect(await printed(() => reviewList({ json: true }))).toEqual({
      out: { ok: true, sets: [] },
      code: 0,
    });
    const approve = { action: 'approve' } as const;
    expect(await printed(() => reviewDecide('set-1', approve, { json: true }))).toEqual({
      out: { ok: true, action: 'approve', set: { title: 'M1 student player', state: 'published' } },
      code: 0,
    });
    env.APE_ENV = 'production';
    expect(await printed(() => reviewDecide('set-1', approve, { json: true }))).toEqual({
      out: { ok: false, error: expect.stringMatching(/only in development/) },
      code: 2,
    });
  });
});
