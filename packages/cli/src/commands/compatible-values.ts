import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { markSensitive, marksFor } from '@buffcore/db';
import type { ModuleManifest } from '@buffcore/server';
import type { ManifestData } from './compatible-data.ts';

// Emails is a dependency of modules, already shipped with the CLI. Load trusted code before children.
const { defineEmail } = (await import(
  pathToFileURL(createRequire(import.meta.resolve('@buffcore/modules')).resolve('@buffcore/emails'))
    .href
)) as { defineEmail(template: Record<string, unknown>): unknown };

export class LiveValueRequired extends Error {}
interface ValuePath {
  package: string;
  path: (string | number)[];
  registry?: string;
  entry?: string;
}
interface LiveValue extends ValuePath {
  field: string;
}
let liveValues = new Map<string, LiveValue>();
const unavailable = (value: LiveValue) => {
  liveValues.set(JSON.stringify(value), value);
  throw new LiveValueRequired();
};

/** Keep resolver errors as well as placeholder uses, including uses a validator catches. */
export function checkAvailable(check: () => void): { error?: unknown; live: LiveValue[] } {
  const previous = liveValues;
  liveValues = new Map();
  try {
    check();
    return { live: [...liveValues.values()] };
  } catch (error) {
    return { error, live: [...liveValues.values()] };
  } finally {
    liveValues = previous;
  }
}

function opaqueSchema(path: ValuePath): object {
  const unavailableSchema = () => unavailable({ ...path, field: 'safeParse' });
  return new Proxy(
    { parse: unavailableSchema, safeParse: unavailableSchema },
    {
      get: (target, key) =>
        Object.hasOwn(target, key) ? Reflect.get(target, key) : unavailableSchema(),
      has: (target, key) => Object.hasOwn(target, key) || unavailableSchema(),
      getOwnPropertyDescriptor: (target, key) =>
        Object.hasOwn(target, key)
          ? Reflect.getOwnPropertyDescriptor(target, key)
          : unavailableSchema(),
      getPrototypeOf: unavailableSchema,
      ownKeys: unavailableSchema,
    },
  );
}

/** Function presence is data. A validator may inspect it, but cannot execute candidate code. */
function restore(value: unknown, path: ValuePath): unknown {
  if (Array.isArray(value))
    return value.map((item, index) => restore(item, { ...path, path: [...path.path, index] }));
  if (!value || typeof value !== 'object') return value;
  const data = value as Record<string, unknown>;
  if (data.$compatibleFunction === true)
    return () =>
      unavailable({
        ...path,
        path: path.path.slice(0, -1),
        field: String(path.path.at(-1)),
      });
  if (data.$compatibleSchema === true) return opaqueSchema(path);
  if (data.$compatibleEmail)
    return defineEmail(restore(data.$compatibleEmail, path) as Record<string, unknown>);
  const context =
    path.path[0] === 'contributes' && path.path.length === 2 && typeof data.to === 'string'
      ? { ...path, registry: data.to }
      : path;
  return Object.fromEntries(
    Object.entries(data).map(([key, item]) => [
      key,
      restore(item, {
        ...context,
        ...(path.path[0] === 'contributes' && path.path.length === 3 && path.path[2] === 'entries'
          ? { entry: key }
          : {}),
        path: [...path.path, key],
      }),
    ]),
  );
}

export function rebuildManifest(
  data: ManifestData,
  settings?: ModuleManifest['settings'],
): ModuleManifest {
  const { settings: keys, derivedEvents, marks: _marks, ...manifest } = data;
  return {
    ...(restore(manifest, { package: data.key, path: [] }) as ModuleManifest),
    events: { ...manifest.events, ...derivedEvents },
    ...(keys !== undefined && settings ? { settings } : {}),
  } as ModuleManifest;
}

/** The registry is synchronous; restore its previous fields even when composition refuses data. */
export function withMarks<T>(marks: ManifestData['marks'], check: () => T): T {
  const previous = Object.fromEntries(
    Object.keys(marks ?? {}).map((name) => [name, { ...marksFor(name) }]),
  );
  const replace = (name: string, fields: Record<string, string>) => {
    markSensitive(name, {});
    const current = marksFor(name);
    for (const key of Object.keys(current)) delete current[key];
    Object.assign(current, fields);
  };
  for (const [name, fields] of Object.entries(marks ?? {}))
    markSensitive(name, { ...fields, ...previous[name] });
  try {
    return check();
  } finally {
    for (const [name, fields] of Object.entries(previous)) replace(name, fields);
  }
}
