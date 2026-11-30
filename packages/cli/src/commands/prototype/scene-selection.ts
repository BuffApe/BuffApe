import type { Scene, Scenes } from '@buffcore/config';
import { t } from './messages.ts';

export type SceneSelection = string | string[];

/** Keep the single-pattern transport shape used by existing consumers. */
export function sceneSelection(value: SceneSelection | undefined): SceneSelection | undefined {
  if (value === undefined) return;
  const patterns = (Array.isArray(value) ? value : [value]).flatMap((s) => s.split(','));
  return patterns.length === 1 ? patterns[0] : patterns;
}

export class SceneSelectionError extends Error {
  readonly details: string[];
  constructor(patterns: string[]) {
    const details = patterns.map((pattern) => t('prototype.unknownScene', { pattern }));
    super(details.join('\n'));
    this.details = details;
  }
}

/** Each pattern must match; return their union once, in the product's scene order. */
export function pickScenes(scenes: Scenes, value: SceneSelection | undefined): Scene[] {
  const selection = sceneSelection(value);
  if (selection === undefined) return [...scenes.scenes];
  const patterns = Array.isArray(selection) ? selection : [selection];
  const keys = new Set<string>();
  const missing: string[] = [];
  for (const pattern of patterns) {
    const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : undefined;
    const found = scenes.scenes.filter((s) =>
      prefix === undefined ? s.key === pattern : s.key.startsWith(prefix),
    );
    if (!found.length) missing.push(pattern);
    for (const scene of found) keys.add(scene.key);
  }
  if (missing.length) throw new SceneSelectionError(missing);
  return scenes.scenes.filter((s) => keys.has(s.key));
}
