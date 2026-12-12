import { type App, type ModuleManifest, registry } from '@buffcore/server';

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

/**
 * Role names no package may add: `owner` is the core role that holds everything, `admin` would
 * read as if it did, and `requester` is what rules call whoever asked for a call. A role a package adds is only a name: it gives what routes naming it
 * in their `roles` allow, never the Owner's routes, and approves only where the Owner's rules say.
 */
export const RESERVED_ROLES = ['owner', 'admin', 'requester'] as const;

const ROLE = /^[a-z][a-z0-9_]*$/;

/** The start's check on a package's roles: plain lowercase names, none reserved. */
export function checkOperatorRoles(roles: readonly string[]): string | undefined {
  if (!Array.isArray(roles) || !roles.length) return 'name at least one role';
  const bad = roles.find((role) => typeof role !== 'string' || !ROLE.test(role));
  if (bad !== undefined) return `"${bad}" isn't a role name (lowercase letters, digits, _)`;
  const reserved = roles.find((role) => (RESERVED_ROLES as readonly string[]).includes(role));
  if (reserved) return `"${reserved}" is reserved: no package adds it`;
}

/**
 * Operator roles packages add to the product's, under each package's key (an extension's entries
 * start with its key): `operatorRoles.add({ publish: ['writer', 'editor'] })`. Like the product's
 * roles, a route names one in its `roles`, and the Owner holds every one. Two packages naming
 * the same role share it.
 */
export const operatorRoles = registry<readonly string[]>('identity.roles', {
  check: checkOperatorRoles,
});

/** Every operator role here: the core Owner, the product's, and those its packages add. */
export const knownRoles = (app: App): string[] => [
  ...new Set([
    'owner',
    ...identityOptions(app).roles,
    ...[...operatorRoles.entries(app).values()].flat(),
  ]),
];
