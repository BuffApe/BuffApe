import { afterEach, expect, it, vi } from 'vitest';
import * as checkout from './commands/ui/prototype-checkout.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await clearManualSnapshots();
});

it.each(['en_US.UTF-8', 'es_ES.UTF-8'])(
  '%s: a fresh read is explicitly empty; mutation still needs a change',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const f = await manualSnapshotFixture();
    const read = vi.spyOn(checkout, 'readSnapshotCheckout');
    const source = vi.spyOn(checkout, 'snapshotCheckout');
    expect(await f.call('/api/prototype/snapshot', { action: 'read', change: '' })).toEqual({
      status: 200,
      body: { status: 'empty', change: '' },
    });
    for (const action of ['start', 'stop']) {
      const reply = await f.call('/api/prototype/snapshot', { action, change: '' });
      expect(reply.status).toBe(400);
      expect(reply.body.error).toBe(
        locale.startsWith('es')
          ? 'No hay ningún cambio seleccionado para una instantánea.'
          : 'There is no change selected for a snapshot.',
      );
    }
    expect(read).not.toHaveBeenCalled();
    expect(source).not.toHaveBeenCalled();
    expect(f.started).toEqual([]);
  },
);

it('returns a plain read failure sentence instead of an empty source or raw exception', async () => {
  const f = await manualSnapshotFixture();
  vi.spyOn(checkout, 'readSnapshotCheckout').mockRejectedValue(
    new Error('Fixture: checkout is unreadable'),
  );
  expect(await f.call('/api/prototype/snapshot', { action: 'read', change: 'C-001' })).toEqual({
    status: 200,
    body: {
      status: 'unavailable',
      change: 'C-001',
      reason: 'Git could not read the saved source.',
    },
  });
  expect(f.started).toEqual([]);
});
