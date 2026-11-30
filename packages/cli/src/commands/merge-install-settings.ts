import { isDeepStrictEqual } from 'node:util';

/**
 * The only `.npmrc` keys a merged commit may carry. Each changes how packages are laid out or
 * checked inside the checkout; none names a folder, a store, a registry, a shell, a hook or a
 * version of node. Any other key, spelling or line refuses.
 */
export const NPMRC_KEYS = new Set([
  'auto-install-peers',
  'dedupe-peer-dependents',
  'engine-strict',
  'hoist',
  'hoist-pattern',
  'link-workspace-packages',
  'node-linker',
  'prefer-workspace-packages',
  'public-hoist-pattern',
  'resolution-mode',
  'resolve-peers-from-workspace-root',
  'save-exact',
  'save-prefix',
  'shamefully-hoist',
  'strict-peer-dependencies',
]);
const WORKSPACE_KEYS = new Set(['packages', 'catalog', 'catalogs']);

/** No escape, drive, home, stream or control character, and no segment Windows would trim. */
export const plainSpelling = (path: string) =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters refuse
  !/[%:~\u0000-\u001f\u007f]/.test(path) &&
  path.split(/[\\/]/).every((part) => part === '.' || part === '..' || !/[. ]$/.test(part));

/** Each `.npmrc` line is blank, a comment or an allowed `key=value` (lines split as ini does). */
export const npmrcAllowed = (text: string) =>
  text.split(/[\r\n]+/).every((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) return true;
    const key = /^([a-z0-9-]+)(?:\[\])?\s*=/.exec(trimmed)?.[1];
    return key !== undefined && NPMRC_KEYS.has(key);
  });

/**
 * Why a `pnpm-workspace.yaml` may not be installed with: a key but `packages`, `catalog` and
 * `catalogs` (a setting), or a pattern that leaves its folder by its words (a link; the folders a
 * pattern finds are the lockfile's importers, checked by their real paths).
 */
export function workspaceRefusal(workspace: Record<string, unknown>) {
  if (Object.keys(workspace).some((key) => !WORKSPACE_KEYS.has(key))) return 'setting' as const;
  for (const pattern of [workspace.packages ?? []].flat())
    if (
      typeof pattern !== 'string' ||
      !plainSpelling(pattern) ||
      /^!?[\\/]/.test(pattern) ||
      /(^!?|[\\/])\.\.([\\/]|$)/.test(pattern)
    )
      return 'link' as const;
  return undefined;
}

/** package.json's `pnpm`, `packageManager` and `devEngines` fields are exactly main's. */
export const mainsFields = (manifest: Record<string, unknown>, main: Record<string, unknown>) =>
  ['pnpm', 'packageManager', 'devEngines'].every((key) =>
    isDeepStrictEqual(manifest[key], main[key]),
  );
