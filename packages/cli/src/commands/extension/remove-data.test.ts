import { revertModule } from '@buffcore/db';
import { revokeExtensionIntakeKeys } from '@buffcore/modules/connect';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openApp } from '../../project.ts';
import { realSteps } from './steps.ts';

vi.mock('../../project.ts', () => ({ openApp: vi.fn() }));
vi.mock('@buffcore/modules/connect', () => ({ revokeExtensionIntakeKeys: vi.fn() }));
vi.mock('@buffcore/db', async (original) => ({
  ...(await original<typeof import('@buffcore/db')>()),
  revertModule: vi.fn(),
}));

describe('extension removal data cleanup', () => {
  const ctx = { removal: true };
  const close = vi.fn();
  const execute = vi.fn();
  const app = {
    orm: { em: { fork: () => ({ execute }) } },
    migrationSets: vi.fn(() => [] as { module: string }[]),
    composition: {
      byKey: new Map([['alpha', { entities: [{ meta: { tableName: 'alpha_items' } }] }]]),
      extensions: new Map([['alpha', { package: '@example/alpha' }]]),
    },
    ctx: () => ctx,
    close,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(openApp).mockResolvedValue(app as unknown as Awaited<ReturnType<typeof openApp>>);
    vi.mocked(revokeExtensionIntakeKeys).mockResolvedValue(undefined);
    execute.mockResolvedValue([{ t: null }]);
    app.migrationSets.mockReturnValue([]);
  });

  it('revokes the removed extension keys before closing the loaded product', async () => {
    await expect(realSteps.tables('product', 'alpha', false)).resolves.toEqual({
      held: [],
      reverted: [],
    });
    expect(revokeExtensionIntakeKeys).toHaveBeenCalledExactlyOnceWith(ctx, 'alpha');
    expect(vi.mocked(revokeExtensionIntakeKeys).mock.invocationCallOrder[0]).toBeLessThan(
      close.mock.invocationCallOrder[0] as number,
    );
    expect(close).toHaveBeenCalledOnce();
  });

  it('also revokes keys for extensions without tables', async () => {
    await realSteps.tables('product', 'beta', true);
    expect(execute).not.toHaveBeenCalled();
    expect(revokeExtensionIntakeKeys).toHaveBeenCalledExactlyOnceWith(ctx, 'beta');
  });

  it('revokes keys after the extension down migrations remove its tables', async () => {
    app.migrationSets.mockReturnValue([{ module: 'alpha' }]);
    vi.mocked(revertModule).mockResolvedValueOnce(['alpha/0001-init']);
    await expect(realSteps.tables('product', 'alpha', true)).resolves.toEqual({
      held: [],
      reverted: ['alpha/0001-init'],
    });
    expect(vi.mocked(revertModule).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(revokeExtensionIntakeKeys).mock.invocationCallOrder[0] as number,
    );
  });

  it('leaves keys alone when tables still prevent removal, including after a drop attempt', async () => {
    execute.mockResolvedValue([{ t: 'alpha_items' }]);
    for (const drop of [false, true]) {
      await expect(realSteps.tables('product', 'alpha', drop)).resolves.toEqual({
        held: ['alpha_items'],
        reverted: [],
      });
    }
    expect(revokeExtensionIntakeKeys).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('refuses to remove data if the requested package is not the loaded extension', async () => {
    app.migrationSets.mockReturnValue([{ module: 'alpha' }]);
    await expect(realSteps.tables('product', 'alpha', true, '@example/other')).rejects.toThrow(
      'Load @example/other as alpha before removing it so ape can check for its tables.',
    );
    expect(revertModule).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(revokeExtensionIntakeKeys).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it('fails removal and closes the product if key revocation or its audit fails', async () => {
    vi.mocked(revokeExtensionIntakeKeys).mockRejectedValueOnce(new Error('Audit unavailable'));
    await expect(realSteps.tables('product', 'alpha', false)).rejects.toThrow('Audit unavailable');
    expect(close).toHaveBeenCalledOnce();
  });
});
