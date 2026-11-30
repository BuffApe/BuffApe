import { expect, it } from 'vitest';
import { reusedSnapshotSceneSchema } from './workbench-prototype.ts';

it('accepts only a scene key and a commit spelling for the snapshot approval chip', () => {
  expect(
    reusedSnapshotSceneSchema.parse({
      scene: 'settings',
      commit: 'fcac789',
      screenshot: '/ignored.png',
    }),
  ).toEqual({ scene: 'settings', commit: 'fcac789' });
  expect(
    reusedSnapshotSceneSchema.safeParse({ scene: 'settings', commit: '../path' }).success,
  ).toBe(false);
  expect(reusedSnapshotSceneSchema.safeParse({ scene: '', commit: 'fcac789' }).success).toBe(false);
});
