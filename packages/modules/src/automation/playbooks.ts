import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  listPlaybooks,
  PLAYBOOK_AREA,
  type Playbook,
  readPlaybook,
} from '@buffcore/contracts/automation';
import { type App, AppError, type Ctx, handle, type ModuleManifest } from '@buffcore/server';
import { automationConfig } from './config.ts';

/**
 * Playbooks (AUTOMATION.md): the product's Markdown files, one per business area, read once when
 * the app starts (the server's start, or the first read on the worker). A change to a file shows
 * after a restart: in Beta they change by pull request.
 */

const TITLE = /^#[ \t]+(\S.*?)[ \t]*$/m;

/** A file's text the same on every platform: no byte order mark, line ends as `\n`. */
const clean = (text: string) =>
  (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(/\r\n?/g, '\n');

/** The files of a folder, as playbooks in area order. A missing folder is an empty list. */
export async function readPlaybooks(
  folder: string,
  skipped: (file: string) => void = () => undefined,
): Promise<Playbook[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch((error: unknown) => {
    if ((error as { code?: string }).code === 'ENOENT') return [];
    throw error;
  });
  const found: Playbook[] = [];
  await Promise.all(
    entries.map(async (entry) => {
      // Only plain files here: a link could lead out of the folder, and a folder holds none.
      if (!entry.isFile() || !entry.name.endsWith('.md')) return;
      const area = entry.name.slice(0, -'.md'.length);
      if (!PLAYBOOK_AREA.test(area)) return skipped(entry.name);
      const body = clean(await readFile(join(folder, entry.name), 'utf8'));
      found.push({ area, title: TITLE.exec(body)?.[1] ?? area, body });
    }),
  );
  return found.sort((a, b) => a.area.localeCompare(b.area, 'en'));
}

const loaded = new WeakMap<App, Promise<readonly Playbook[]>>();

/** The product's playbooks in area order, read the first time they are asked for. */
export async function playbooks(ctx: Pick<Ctx, 'app'>): Promise<readonly Playbook[]> {
  const { app } = ctx;
  let list = loaded.get(app);
  if (!list) {
    const folder = resolve(process.cwd(), automationConfig(app).playbooksDir ?? 'playbooks');
    list = readPlaybooks(folder, (file) =>
      app.log.warn({ file }, 'playbook skipped: name it like support.md (lower case, - and _)'),
    );
    loaded.set(app, list);
  }
  return list;
}

/**
 * One playbook, for an agent or an AI purpose to follow. An area that is not a playbook's name,
 * such as a path (`../secrets`), is refused; one the product has no playbook for is not found.
 */
export async function playbook(ctx: Pick<Ctx, 'app'>, area: string): Promise<Playbook> {
  if (!PLAYBOOK_AREA.test(area)) throw new AppError('bad_request', { area });
  const found = (await playbooks(ctx)).find((p) => p.area === area);
  if (!found) throw new AppError('not_found', { area });
  return found;
}

/** The routes offered to machines: nothing in a playbook is sensitive. */
export const playbookRoutes = [
  handle(listPlaybooks, async (_req, ctx) => ({
    items: (await playbooks(ctx)).map(({ area, title }) => ({ area, title })),
  })),
  handle(readPlaybook, ({ params }, ctx) => playbook(ctx, params.area)),
];

/** Read the folder when the server starts, so a folder that can't be read stops the start. */
export const playbooksPlugin: NonNullable<ModuleManifest['plugin']> = async (_fastify, app) => {
  await playbooks({ app });
};
