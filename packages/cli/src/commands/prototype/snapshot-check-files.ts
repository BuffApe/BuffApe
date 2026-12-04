import { join } from 'node:path';

/**
 * The code that draws and checks a scene, that proves its requests and decides its file set, and
 * the words its findings use: in every fingerprint, so a change to any of them redraws every scene.
 */
const checks = [
  'browser',
  'checks',
  'fonts',
  'font-samples',
  'full-shot',
  'measure',
  'media-ready',
  'messages',
  'messages.en',
  'module-errors',
  'readable',
  'scene',
  'scene-check',
  'scene-load',
  'scene-look',
  'scene-ready',
  'scene-render',
  'snapshot-bundle',
  'snapshot-dependencies',
  'snapshot-inputs',
  'snapshot-metro-inputs',
  'snapshot-recovery',
  'snapshot-registry',
  'snapshot-requests',
  'snapshot-scene-inputs',
  'snapshot-served-inputs',
  'snapshot-surface-inputs',
  'snapshot-themes',
  'snapshot-vite-inputs',
];

/** The files of `checks`, beside this one. */
export function sceneCheckFiles() {
  const extension = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
  return [...checks.map((name) => name + extension), 'drawn-text.js'].map((file) =>
    join(import.meta.dirname, file),
  );
}
