import type { ProductConfig } from '@buffcore/config';
import type { App } from './app.ts';
import {
  checkExtensionMigrations,
  checkExtensions,
  type GrantedExtension,
} from './composition-extensions.ts';
import { indexNames, type NamesIndex } from './composition-names.ts';
import { orderPackages } from './composition-order.ts';
import { type MergedContributions, mergeContributions } from './contributions.ts';
import type { EventDef, ModuleManifest } from './module.ts';
import { resolveSettings } from './settings.ts';

/**
 * The composition checked and indexed, once, at start (the kernel contract, §4): the packages in
 * order and everything they declare, by name, so nothing scans the package list per call.
 */
export interface ResolvedComposition extends NamesIndex, MergedContributions {
  /** The packages in order: each after those it requires, BuffCore's before the product's. */
  modules: readonly ModuleManifest[];
  byKey: ReadonlyMap<string, ModuleManifest>;
  /** Each composed package's settings, as its schema read them. */
  settings: ReadonlyMap<string, unknown>;
  /** Keys in the composition's `settings` for packages that aren't composed. */
  unusedSettings: readonly string[];
  /** The extensions, by key: each one's package and what it may read and call (its grant). */
  extensions: ReadonlyMap<string, GrantedExtension>;
  /** Each package's events, by its key, with those it derives from its settings. */
  moduleEvents: ReadonlyMap<string, Readonly<Record<string, EventDef>>>;
}

/**
 * Check a composition and index it. Run once at start by `createApp` (the API, the worker, the
 * CLI's commands that open the app, the test kit) and by `ape manifest`. Throws, naming the
 * package and what to do, on: a key listed twice; a required package missing; BuffCore outside a
 * package's range; requires in a cycle; an extension that names anything without its key, keeps
 * rows without answering privacy, or declares more than the product's grant; a table, route path,
 * event, job or registry entry with two owners; an entry its registry's owner refuses; settings
 * that don't fit their schema.
 */
export function resolveComposition(composition: {
  modules: readonly ModuleManifest[];
  settings?: Readonly<Record<string, unknown>>;
  /** The product's config: the grants of its extensions. */
  product?: Pick<ProductConfig, 'extensions'>;
}): ResolvedComposition {
  checkExtensionMigrations(composition.modules, composition.product);
  const modules = orderPackages(composition.modules);
  const moduleEvents = eventsOf(modules, composition.settings);
  const extensions = checkExtensions(modules, composition.product, moduleEvents);
  const names = indexNames(modules, moduleEvents);
  const merged = mergeContributions(modules);
  const { values, unused } = resolveSettings(modules, composition.settings);
  return {
    modules,
    byKey: new Map(modules.map((m) => [m.key, m])),
    ...names,
    ...merged,
    settings: values,
    unusedSettings: unused,
    extensions,
    moduleEvents,
  };
}

/**
 * Each package's events, by its key: those it declares and those it derives from its settings
 * (`eventsFromSettings`). Only those packages' settings are read this early; every package's are
 * checked last, so other start problems are named first, as before. The manifests stay the objects
 * given, since a feature finds its configuration by its manifest.
 */
function eventsOf(
  modules: readonly ModuleManifest[],
  given: Readonly<Record<string, unknown>> | undefined,
): ReadonlyMap<string, Readonly<Record<string, EventDef>>> {
  const { values } = resolveSettings(
    modules.filter((m) => m.eventsFromSettings),
    given,
  );
  return new Map(
    modules.map((m) => [m.key, { ...m.events, ...m.eventsFromSettings?.(values.get(m.key)) }]),
  );
}

/** Whether a package is composed: `has(app, 'realtime')`. */
export const has = (app: Pick<App, 'composition'>, key: string): boolean =>
  app.composition.byKey.has(key);
