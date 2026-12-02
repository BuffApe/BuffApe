import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, parse, relative, resolve, sep } from 'node:path';
import { isObject, SettingsRefusal, updateLocalSettings } from './local-settings.ts';
import { holdsSecrets } from './secret-folders.ts';

/** Why a folder may not be added; each has a sentence in stream.en.ts as `chat.allow.<why>`. */
export type FolderRefusal =
  | 'notAbsolute'
  | 'missing'
  | 'notFolder'
  | 'root'
  | 'home'
  | 'inside'
  | 'linked'
  | 'secrets'
  | 'settings';

export class AllowRefusal extends Error {
  readonly why: FolderRefusal;
  constructor(why: FolderRefusal) {
    super(why);
    this.why = why;
  }
}

const windows = process.platform === 'win32';
const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
/** `child` is `parent` or inside it. */
function within(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

/**
 * The folder the person may allow: absolute, there, a folder, itself (no link), not a whole disk,
 * not the home folder or one that holds it, outside the product, and not a folder of sign-ins or
 * keys (`.ssh`, `.aws`, `secrets` and the like). Returns its real path.
 */
export async function allowableFolder(product: string, path: string): Promise<string> {
  // On Windows `\notes` counts as absolute yet means the current drive: a drive or share is required.
  if (!isAbsolute(path) || (windows && !/^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path)))
    throw new AllowRefusal('notAbsolute');
  const entry = await fs.stat(path).catch(() => undefined);
  if (!entry) throw new AllowRefusal('missing');
  if (!entry.isDirectory()) throw new AllowRefusal('notFolder');
  const [real, home, root] = await Promise.all([
    fs.realpath(path),
    fs.realpath(homedir()),
    fs.realpath(product),
  ]);
  if (parse(real).root === real) throw new AllowRefusal('root');
  if (within(real, home)) throw new AllowRefusal('home');
  if (within(root, real)) throw new AllowRefusal('inside');
  if (holdsSecrets(real) || holdsSecrets(resolve(path))) throw new AllowRefusal('secrets');
  if (!same(real, resolve(path))) throw new AllowRefusal('linked');
  return real;
}

/**
 * Adds `folder` to `permissions.additionalDirectories` in `<product>/.claude/settings.local.json`:
 * made when missing, every other setting kept, never twice, written whole or not at all.
 * Returns false when the folder was there already.
 */
export async function addAdditionalDirectory(product: string, folder: string): Promise<boolean> {
  try {
    return await updateLocalSettings(product, (settings) => {
      const permissions = settings.permissions ?? {};
      if (!isObject(permissions)) throw new AllowRefusal('settings');
      const list = permissions.additionalDirectories ?? [];
      if (!Array.isArray(list)) throw new AllowRefusal('settings');
      if (list.some((entry) => typeof entry === 'string' && same(resolve(product, entry), folder)))
        return undefined;
      return {
        ...settings,
        permissions: { ...permissions, additionalDirectories: [...list, folder] },
      };
    });
  } catch (error) {
    throw error instanceof SettingsRefusal ? new AllowRefusal('settings') : error;
  }
}
