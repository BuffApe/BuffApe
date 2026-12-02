import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

/**
 * Folders that hold sign-ins and keys. The folder an agent was refused comes from what the agent
 * tried to read, so one click must never hand it these, at any depth;
 * and the limits refuse every read of them, at every level.
 */
export const SECRET_FOLDERS = new Set([
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.kube',
  '.docker',
  '.gcloud',
  '.password-store',
  'secrets',
]);
export const holdsSecrets = (path: string) =>
  path.split(/[\\/]+/).some((part) => SECRET_FOLDERS.has(part.toLowerCase()));

/**
 * The secret folders the turn's own folder lies in, as in a product kept under `secrets/`. The
 * limits count only what lies below the turn's folder (limits.ts), so the deny rules for these
 * names reach inside the product and the person's own home folder of that name, not the folders
 * the product sits in. Plain Node only.
 */
export const enclosingSecrets = (folder: string): string[] =>
  [...SECRET_FOLDERS].filter((name) => pathParts(folder).includes(name));

const pathParts = (folder: string) =>
  resolve(folder)
    .split(/[\\/]+/)
    .map((part) => part.toLowerCase());

/** The person's home folder of that name, unless the turn's folder lies inside it. */
export function homeSecret(name: string, folder: string): string | undefined {
  const path = join(homedir(), name);
  const below = relative(path, resolve(folder));
  return below === '' || (!below.startsWith('..') && !isAbsolute(below)) ? undefined : path;
}
