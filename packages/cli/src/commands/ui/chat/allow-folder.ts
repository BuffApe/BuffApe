import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path';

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
/**
 * Folders that hold sign-ins and keys. The folder an agent was refused comes from what the agent
 * tried to read, so one click must never hand it these, at any depth.
 */
const SECRET_FOLDERS = new Set([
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
const holdsSecrets = (path: string) =>
  path.split(/[\\/]+/).some((part) => SECRET_FOLDERS.has(part.toLowerCase()));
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

type Json = Record<string, unknown>;
const object = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

async function readSettings(file: string): Promise<Json> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new AllowRefusal('settings');
  }
  try {
    const value: unknown = JSON.parse(text);
    if (object(value)) return value;
  } catch {
    // Not JSON: never overwritten.
  }
  throw new AllowRefusal('settings');
}

/** A scanner or an editor can hold the file for a moment on Windows: a few short tries. */
async function replace(temporary: string, file: string): Promise<void> {
  for (let n = 1; ; n++) {
    try {
      return await fs.rename(temporary, file);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (n >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) {
        await fs.rm(temporary, { force: true });
        throw error;
      }
      await new Promise((done) => setTimeout(done, 20 * n));
    }
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Adds `folder` to `permissions.additionalDirectories` in `<product>/.claude/settings.local.json`:
 * made when missing, every other setting kept, never twice, written whole or not at all.
 * Returns false when the folder was there already.
 */
export function addAdditionalDirectory(product: string, folder: string): Promise<boolean> {
  const next = queue.then(async () => {
    const file = join(product, '.claude', 'settings.local.json');
    const settings = await readSettings(file);
    const permissions = settings.permissions ?? {};
    if (!object(permissions)) throw new AllowRefusal('settings');
    const list = permissions.additionalDirectories ?? [];
    if (!Array.isArray(list)) throw new AllowRefusal('settings');
    if (list.some((entry) => typeof entry === 'string' && same(resolve(product, entry), folder)))
      return false;
    const text = `${JSON.stringify(
      { ...settings, permissions: { ...permissions, additionalDirectories: [...list, folder] } },
      null,
      2,
    )}\n`;
    await fs.mkdir(join(product, '.claude'), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, text, { flag: 'wx' });
    await replace(temporary, file);
    return true;
  });
  queue = next.catch(() => undefined);
  return next;
}
