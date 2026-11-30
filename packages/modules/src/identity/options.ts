import type { App, ModuleManifest } from '@buffcore/server';

/** What a product sets about people and access (a tutoring app: households, `H-` IDs, its roles). */
export interface IdentityOptions {
  /** What an account is called in data, e.g. 'household'. */
  accountKind?: string;
  /** The display ID prefix operators read out, e.g. 'H' for H-7KQ2MD. */
  displayPrefix?: string;
  /** The product's operator roles, besides the core Owner. */
  roles?: readonly string[];
  /**
   * The roles a person can hold in an account (the presets), besides Owner, who holds every
   * right: each with the action keys it gives, e.g. `{ builder: ['projects.start_change'],
   * viewer: ['identity.list_rights'] }`. An account's owner can change them for that account.
   */
  accountRoles?: Readonly<Record<string, readonly string[]>>;
}

const configured = new WeakMap<ModuleManifest, IdentityOptions>();

export function setIdentityOptions(manifest: ModuleManifest, options: IdentityOptions): void {
  configured.set(manifest, options);
}

export function identityOptions(app: App): Required<IdentityOptions> {
  const manifest = app.modules.find((m) => m.key === 'identity');
  const options = (manifest && configured.get(manifest)) ?? {};
  return { accountKind: 'default', displayPrefix: 'A', roles: [], accountRoles: {}, ...options };
}
