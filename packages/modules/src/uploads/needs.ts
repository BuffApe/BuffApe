import { type App, registry } from '@buffcore/server';
import { uploadsConfig } from './config.ts';

/**
 * What a package needs of an upload kind the product declares: that it exists, who owns it, and
 * how long it keeps files. Checked when the server starts, so a product that declares the kind
 * otherwise doesn't start (`uploadKindNeeds.add({ 'publish.media': { kind: 'content_media', … } })`).
 */
export interface UploadKindNeed {
  kind: string;
  owner?: 'account' | 'product';
  /** `null`: the kind must keep files until they are deleted. */
  keepDays?: number | null;
}

export const uploadKindNeeds = registry<UploadKindNeed>('uploads.needs');

/** Refuse the start when a declared kind doesn't meet a package's need, naming both. */
export function checkKindNeeds(app: App): void {
  const kinds = uploadsConfig(app).kinds;
  for (const [key, need] of uploadKindNeeds.entries(app)) {
    const kind = Object.hasOwn(kinds, need.kind) ? kinds[need.kind] : undefined;
    const owner = kind?.owner ?? 'account';
    const wrong = !kind
      ? 'declared'
      : need.owner !== undefined && owner !== need.owner
        ? `owned by the ${need.owner}`
        : need.keepDays !== undefined && kind.keepDays !== need.keepDays
          ? `kept for keepDays: ${need.keepDays}`
          : null;
    if (wrong) throw new Error(`Upload kind "${need.kind}" must be ${wrong}, as ${key} needs`);
  }
}
