import { marksFor } from '@buffcore/db';
import type { ModuleManifest } from '@buffcore/server';
import type { ManifestData } from './compatible-data.ts';

/** Functions become inert objects; no candidate serializer or schema enters the parent. */
function plain(value: unknown, depth = 0): unknown {
  if (depth > 40) throw new Error('Manifest nesting limit');
  if (typeof value === 'function') return { $compatibleFunction: true };
  if (value && typeof value === 'object' && 'safeParse' in value)
    return { $compatibleSchema: true };
  if (
    value &&
    typeof value === 'object' &&
    'subject' in value &&
    'key' in value &&
    typeof value.subject === 'function'
  )
    return {
      $compatibleEmail: Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, plain(item, depth + 1)]),
      ),
    };
  if (Array.isArray(value)) return value.map((item) => plain(item, depth + 1));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([key, item]) => [key, plain(item, depth + 1)]),
    );
  return value;
}

const declarations = [
  'requires',
  'scope',
  'events',
  'catalog',
  'extension',
  'contributes',
  'purposes',
  'services',
  'switches',
  'hooks',
] as const;

/** Project the declarations; never serialize live schemas, handlers or entity definitions. */
export function extractManifest(m: ModuleManifest, settings?: unknown): ManifestData {
  const data: Record<string, unknown> = { key: m?.key, description: m?.description };
  for (const key of declarations) if (m?.[key] !== undefined) data[key] = plain(m[key]);
  if (m?.routes)
    data.routes = m.routes.map(({ route }) => ({
      route: Object.fromEntries(
        Object.entries(route)
          .filter(([key]) => !['params', 'query', 'body', 'response'].includes(key))
          .map(([key, value]) => [key, plain(value)]),
      ),
    }));
  if (m?.entities)
    data.entities = m.entities.map((entity) => {
      const meta = (entity as { meta?: { tableName?: string; className?: string } }).meta;
      return {
        meta: {
          tableName: meta?.tableName ?? meta?.className ?? String(entity),
          ...(meta?.className ? { className: meta.className } : {}),
        },
      };
    });
  if (m?.jobs) data.jobs = m.jobs.map(({ run: _run, ...job }) => plain(job));
  if (m?.settings) data.settings = Object.keys(m.settings.shape);
  if (m?.eventsFromSettings) {
    const value = m.settings ? m.settings.parse(settings ?? {}) : settings;
    data.derivedEvents = plain(m.eventsFromSettings(value));
  }
  if (m?.entities)
    data.marks = Object.fromEntries(
      m.entities.flatMap((entity) => {
        const name = (entity as { meta?: { className?: string } }).meta?.className;
        return name ? [[name, { ...marksFor(name) }]] : [];
      }),
    );
  if (m?.plugin) data.plugin = true;
  return data as ManifestData;
}
