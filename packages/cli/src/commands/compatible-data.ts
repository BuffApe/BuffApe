import { createHash } from 'node:crypto';
import { isUploadKind } from '@buffcore/config';
import { z } from 'zod';

const strings = z.array(z.string());
const messages = z.record(z.string(), z.string());
export const catalogData = z.object({ en: messages }).catchall(messages);
const object = z.record(z.string(), z.json());
// Schemas and functions never cross the pipe. Keep the fields the kernel inspects.
export const manifestData = z.strictObject({
  key: z.string().min(1),
  description: z.string().min(1),
  requires: z.object({ buffcore: z.string().optional(), modules: strings.optional() }).optional(),
  scope: z.enum(['app', 'buffcore']).optional(),
  routes: z
    .array(
      z.object({
        route: z
          .object({
            method: z.string(),
            path: z.string(),
            name: z.string().optional(),
            description: z.string().optional(),
            mcp: z.boolean().optional(),
            flow: z.literal(true).optional(),
            closedBecause: z.string().optional(),
            carries: strings.optional(),
            intake: z.boolean().optional(),
          })
          .catchall(z.json()),
      }),
    )
    .optional(),
  entities: z
    .array(
      z.object({ meta: z.object({ tableName: z.string(), className: z.string().optional() }) }),
    )
    .optional(),
  events: z.record(z.string(), object).optional(),
  jobs: z
    .array(
      z
        .object({
          name: z.string(),
          every: z.string().optional(),
          on: z.string().optional(),
          tries: z.number().optional(),
        })
        .catchall(z.json()),
    )
    .optional(),
  settings: strings.optional(),
  derivedEvents: z.record(z.string(), object).optional(),
  marks: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  hooks: object.optional(),
  plugin: z.boolean().optional(),
  contributes: z.array(object).optional(),
  purposes: z.array(object).optional(),
  services: object.optional(),
  switches: object.optional(),
  catalog: catalogData.optional(),
  extension: z
    .object({
      reads: strings,
      hosts: strings,
      offers: strings.optional(),
      uses: strings.optional(),
      places: z.array(z.object({ host: z.string(), who: z.string(), fields: strings })).optional(),
      uploads: z.array(z.string().refine(isUploadKind)).optional(),
    })
    .optional(),
});
export const extractedData = z.strictObject({
  manifest: manifestData.nullable(),
  catalogs: z.array(catalogData),
});
export type ManifestData = z.infer<typeof manifestData>;
export type ExtractedMessage = z.infer<typeof extractedData>;
export interface ExtractedData {
  manifest: ManifestData;
  catalogs: ExtractedMessage['catalogs'];
}

/** Sorted recursively, including objects inside arrays; independent of property insertion order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value) as string;
}
export const manifestHash = (data: ManifestData): string =>
  createHash('sha256').update(canonical(data)).digest('hex');
export const manifestHashes = (hashes: (string | null)[]): string =>
  createHash('sha256').update(canonical(hashes)).digest('hex');

// Rebuilding uses trusted inert values, never functions supplied by the child.
export { rebuildManifest as dataManifest } from './compatible-values.ts';
