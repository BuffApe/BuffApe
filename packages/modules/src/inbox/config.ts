import type { FlagSeverity } from '@buffcore/contracts/inbox';
import type { App, ModuleManifest } from '@buffcore/server';

/**
 * Where a "Report a problem" category lands: in Support, or in Safety as a flag of a severity
 * (an item of `safety`'s kind `flag`: a category that lands there needs `safety` on).
 */
export type ReportCategory = { as: 'report' } | { as: 'flag'; severity: FlagSeverity };

/** What a product sets about the inbox: `buffcoreModules(product, { inbox })`. All optional. */
export interface InboxConfig {
  /** "Report a problem" categories by key. Default: one `problem` category, landing in Support. */
  reports?: Readonly<Record<string, ReportCategory>>;
}

export interface InboxSettings {
  reports: Readonly<Record<string, ReportCategory>>;
}

export const INBOX_DEFAULTS: InboxSettings = {
  reports: { problem: { as: 'report' } },
};

/** Whether a category lands in Safety, so the inbox needs `safety` composed. */
export const landsAsFlag = (config: InboxConfig): boolean =>
  Object.values(config.reports ?? {}).some((c) => c.as === 'flag');

const settings = new WeakMap<ModuleManifest, InboxSettings>();

export function setInboxConfig(manifest: ModuleManifest, config: InboxConfig = {}): void {
  settings.set(manifest, { reports: config.reports ?? INBOX_DEFAULTS.reports });
}

/** The report categories in force: the product's, over BuffCore's default. */
export function inboxSettings(app: App): InboxSettings {
  const manifest = app.modules.find((m) => m.key === 'inbox');
  const found = manifest && settings.get(manifest);
  if (!found) throw new Error('The inbox module is not in the composition');
  return found;
}
