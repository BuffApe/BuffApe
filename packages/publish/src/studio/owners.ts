// Which package added each entry of a registry: the studio groups kinds, blocks and templates by
// the piece that brings them. The composition merges entries by key, so the owner is found in the
// modules' own `contributes`, in composition order; a core block is publish's.
import type { App } from '@buffcore/server';

/** Each entry key of registry `name`, with the key of the package that contributed it. */
export function ownersOf(app: App, name: string): Map<string, string> {
  const owners = new Map<string, string>();
  for (const module of app.modules) {
    for (const contribution of (module.contributes ?? []) as readonly unknown[]) {
      const c = contribution as { to?: string; entries?: Record<string, unknown> };
      if (c.to !== name || !c.entries) continue;
      for (const key of Object.keys(c.entries)) if (!owners.has(key)) owners.set(key, module.key);
    }
  }
  return owners;
}

/** Each entry key's piece: its contributor's key, or publish for a core entry. */
export function piecesOf(app: App, name: string): (key: string) => string {
  const owners = ownersOf(app, name);
  return (key) => owners.get(key) ?? 'publish';
}

/** The product's first language, the one the studio writes and reads labels in. */
export const localeOf = (app: App): string => app.product.locales[0] ?? 'en';
