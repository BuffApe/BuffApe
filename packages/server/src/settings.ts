import type { App } from './app.ts';
import type { ModuleManifest } from './module.ts';

// Settings: what a product sets in code for a package, by its key in the composition's `settings`,
// checked against the package's `settings` schema once, at start. Values for a package that isn't
// composed are left unused (shown in `ape manifest`), so turning a feature off needs no other edit.

export interface ResolvedSettings {
  /** Each composed package's settings, as its schema read them (defaults filled in). */
  values: ReadonlyMap<string, unknown>;
  /** Keys of settings for packages that aren't composed. */
  unused: readonly string[];
}

/** Check the product's settings against each package's schema; throws naming the package. */
export function resolveSettings(
  modules: readonly ModuleManifest[],
  given: Readonly<Record<string, unknown>> = {},
): ResolvedSettings {
  const composed = new Map(modules.map((m) => [m.key, m]));
  for (const key of Object.keys(given)) {
    if (composed.has(key) && !composed.get(key)?.settings) {
      throw new Error(
        `Module "${key}" has no settings: remove settings.${key} from the composition.`,
      );
    }
  }
  const values = new Map<string, unknown>();
  for (const m of modules) {
    if (!m.settings) continue;
    const parsed = m.settings.safeParse(given[m.key] ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(all)'}: ${i.message}`);
      throw new Error(
        `Module "${m.key}"'s settings don't fit its schema (${issues.join('; ')}): fix settings.${m.key} in the composition.`,
      );
    }
    values.set(m.key, parsed.data);
  }
  return { values, unused: Object.keys(given).filter((key) => !composed.has(key)) };
}

/** A composed package's settings, as checked at start: `settingsOf<AnalyticsSettings>(app, 'analytics')`. */
export function settingsOf<T>(app: Pick<App, 'composition'>, key: string): T {
  const { settings, byKey } = app.composition;
  if (!byKey.has(key))
    throw new Error(`Module "${key}" isn't composed: turn it on to read its settings`);
  if (!settings.has(key)) throw new Error(`Module "${key}" declares no settings`);
  return settings.get(key) as T;
}
