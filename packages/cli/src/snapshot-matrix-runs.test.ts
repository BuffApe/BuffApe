import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FRAME_SIZES, type Scene } from '@buffcore/config';
import { PSEUDO_LOCALES } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { expect, it, vi } from 'vitest';
import { loadScenes } from './commands/prototype/snapshot-command.ts';
import { plainData } from './commands/prototype/snapshot-hashes.ts';
import { snapshotInputs } from './commands/prototype/snapshot-inputs.ts';
import { chooseMatrix } from './commands/prototype/snapshot-matrix.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// Two runs over the real playground, each a fresh read on other ports (as two worktrees' runs are):
// the first is full and records its shared inputs; a view edit later, the second chooses the floor.
it('chooses the floor on its own after a full run when only a view changed', async () => {
  const root = resolve(import.meta.dirname, '../../../apps/playground');
  const { scenes, theme = themes.neutral } = await loadScenes(root);
  const admin = scenes.filter((scene) => scene.surface === 'admin' && plainData(scene));
  const edited = admin.find((scene) => scene.view === 'SheetScrollScene') as Scene;
  const other = admin.find((scene) => scene.view !== 'SheetScrollScene') as Scene;
  const sample = [edited, other];
  const take = async (ports: [number, number]) => {
    const inputs = await snapshotInputs(
      root,
      sample,
      {
        root,
        looks: [theme],
        frames: FRAME_SIZES,
        product: theme.key,
        locales: ['en', 'es', ...PSEUDO_LOCALES],
        first: 'en',
        intl: new Set<string>(),
        urls: { app: `http://127.0.0.1:${ports[0]}`, admin: `http://127.0.0.1:${ports[1]}` },
        commit: 'aaaaaaa',
        out: root,
      },
      async () => '140',
      undefined,
      {},
    );
    return { parts: inputs.parts?.(), reuse: sample.map(({ key }) => inputs.reuse.get(key)) };
  };
  const file = join(root, 'admin/src/prototype/SheetScrollScene.tsx');
  const original = readFileSync(file);
  const first = await take([50011, 50012]);
  expect(first.parts).toMatch(/^[a-f0-9]{64}$/);
  // No earlier full report: the first run is full, and its report keeps `parts` as `fullInputs`.
  expect(chooseMatrix(false, first.parts, undefined).matrix).toBe('full');
  try {
    writeFileSync(file, `${original.toString('utf8')}\n// a view edit\n`);
    const second = await take([50021, 50022]);
    expect(second.reuse[0]).not.toBe(first.reuse[0]);
    expect(second.parts).toBe(first.parts);
    expect(chooseMatrix(false, second.parts, { fullInputs: first.parts })).toEqual({
      matrix: 'floor',
      reason: 'floor',
    });
  } finally {
    writeFileSync(file, original);
  }
});
