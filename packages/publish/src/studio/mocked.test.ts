// @vitest-environment node
// The studio's parts around the deploy check, templates and starters, with those stubbed: a
// failure maps to the block it names, a draft retries a taken path and gives up, and the starter
// routes pass through.
import { AppError, type Ctx } from '@buffcore/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const checkRelease = vi.fn();
const createFromTemplate = vi.fn();
const pendingStarters = vi.fn();
const dismissStarters = vi.fn();
vi.mock('../check/run.ts', () => ({ checkRelease }));
vi.mock('../records/kinds.ts', () => ({ recordKindOf: () => ({}) }));
vi.mock('../seams/templates.ts', () => ({
  createFromTemplate,
  pageTemplates: { entries: () => new Map([['solo', { kind: 'page', label: 'x.label' }]]) },
  templateUnknown: new Error('template_unknown'),
}));
vi.mock('./starters.ts', () => ({ pendingStarters, dismissStarters }));

const { blockChanges } = await import('./change.ts');
const { startDraft } = await import('./draft.ts');
const { starterRoutes } = await import('./routes.ts');

const ctx = {
  app: { product: { locales: [] }, i18n: { forLocale: () => (key: string) => key } },
} as unknown as Ctx;
const taken = new AppError({ code: 'path_taken', status: 409, messageKey: 'x' });

beforeEach(() => vi.clearAllMocks());

describe('a block’s change', () => {
  it('runs no check when no block is behind its code', async () => {
    expect((await blockChanges(ctx, new Map(), new Map())).size).toBe(0);
    expect(checkRelease).not.toHaveBeenCalled();
  });

  it('keeps each failure on the block it names, with where it broke when known', async () => {
    const failures = [
      {
        itemId: 'i1',
        path: '/a',
        state: 'published',
        problems: [
          { type: 'x.a', index: 1, problem: 'invalid_settings', issues: [{ path: 'text' }] },
        ],
      },
      {
        itemId: 'i2',
        path: '/b',
        state: 'draft',
        problems: [{ type: 'x.a', index: 0, problem: 'no_upgrade' }],
      },
      {
        itemId: 'i3',
        path: '/c',
        state: 'draft',
        problems: [{ type: 'x.b', index: 0, problem: 'no_upgrade' }],
      },
    ];
    checkRelease.mockImplementation(
      async (_ctx: unknown, options: { each: (failure: unknown) => void }) => {
        for (const failure of failures) options.each(failure);
        return { passed: false, failures: [] };
      },
    );
    const changes = await blockChanges(ctx, new Map([['x.a', { from: 1, total: 4 }]]), new Map());
    expect(changes.get('x.a')).toMatchObject({
      from: 1,
      to: 1,
      total: 4,
      failing: 2,
      passed: false,
      breaking: [
        {
          itemId: 'i1',
          path: '/a',
          state: 'published',
          problem: 'invalid_settings',
          where: 'body[1].settings.text',
        },
        { itemId: 'i2', path: '/b', state: 'draft', problem: 'no_upgrade' },
      ],
    });
    // A dry run: the studio's check emits no refusal.
    expect(checkRelease).toHaveBeenCalledWith(ctx, expect.objectContaining({ quiet: true }));
  });
});

describe('a draft from a template', () => {
  it('refuses a template no piece declares', async () => {
    await expect(startDraft(ctx, 'none.here')).rejects.toThrow('template_unknown');
  });

  it('tries the next path while one is taken, and gives up after twenty', async () => {
    createFromTemplate.mockRejectedValueOnce(taken).mockResolvedValueOnce({ itemId: 'd1' });
    expect(await startDraft(ctx, 'solo')).toEqual({ itemId: 'd1', path: '/solo-draft-2' });
    expect(createFromTemplate).toHaveBeenCalledWith(ctx, 'solo', {
      locale: 'en',
      title: 'x.label',
      path: '/solo-draft',
    });
    createFromTemplate.mockReset().mockRejectedValue(taken);
    await expect(startDraft(ctx, 'solo')).rejects.toBe(taken);
    expect(createFromTemplate).toHaveBeenCalledTimes(20);
    createFromTemplate.mockReset().mockRejectedValue(new Error('down'));
    await expect(startDraft(ctx, 'solo')).rejects.toThrow('down');
  });
});

describe('the starter notice’s routes', () => {
  it('lists the pending starters and closes one', async () => {
    pendingStarters.mockResolvedValue([{ piece: 'blog', at: 'now', made: [], seen: false }]);
    const [list, close] = starterRoutes;
    expect(await list?.handler({} as never, ctx)).toEqual({
      starters: [{ piece: 'blog', at: 'now', made: [] }],
    });
    expect(await close?.handler({ body: { piece: 'blog' } } as never, ctx)).toEqual({ ok: true });
    expect(dismissStarters).toHaveBeenCalledWith(ctx, 'blog');
  });
});
