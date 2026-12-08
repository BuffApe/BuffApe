// The start page's files, before the brief starts: what plan/sources/ holds (files a host put there
// show as having come with the project), the host's idea (start-idea.ts), adding through the chat's
// own code and caps, and removing. Once the brief has started, files come from the planning chat.
import { type Dirent, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  type StartSource,
  sourcesRefusal,
  startSourceRemove,
  startSourcesAdded,
  startSourcesAnswer,
} from '@buffcore/contracts/workbench';
import { sourcePath } from '../plan-sources/add.ts';
import { isReadKind, SOURCES_DIR, skippedName } from '../plan-sources/limits.ts';
import { SourcesRefused } from '../plan-sources/messages.ts';
import { t } from './chat/prompt.ts';
import { bringSources } from './chat/sources-route.ts';
import type { UiAnswer, UiRequest, UiRoute } from './routes.ts';
import { briefStarted, forgetIdea, readIdea } from './start-idea.ts';

export { START_IDEA_FILE } from './start-idea.ts';

const MAX_LISTED = 1000;

/** `plan` and `plan/sources` are plain folders (or not there yet), never links. */
function plainFolders(root: string): boolean {
  let at = root;
  for (const part of SOURCES_DIR.split('/')) {
    at = join(at, part);
    try {
      const stat = lstatSync(at);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
    } catch {
      return true;
    }
  }
  return true;
}

function listed(root: string): StartSource[] {
  const files: StartSource[] = [];
  const walk = (folder: string, prefix: string) => {
    let entries: Dirent[];
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (files.length >= MAX_LISTED || skippedName(entry.name)) continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(folder, entry.name), path);
      else if (entry.isFile())
        files.push({
          path,
          bytes: lstatSync(join(folder, entry.name)).size,
          read: isReadKind(path),
        });
    }
  };
  // A link at `plan` or `plan/sources` would list another folder: then nothing is listed.
  if (!plainFolders(root)) return files;
  walk(join(root, SOURCES_DIR), '');
  return files;
}

/** Add and remove belong to the start page: once the brief has started, the planning chat's. */
function beforeStart(root: string, handle: (request: UiRequest) => Promise<UiAnswer>) {
  return async (request: UiRequest): Promise<UiAnswer> =>
    briefStarted(root)
      ? { status: 409, body: { error: t('chat.sourcesStarted') } }
      : handle(request);
}

/** No link from the product's root down to the path: removing stays inside plan/sources/. */
function linked(root: string, path: string): boolean {
  let at = root;
  for (const part of `${SOURCES_DIR}/${path}`.split('/')) {
    at = join(at, part);
    try {
      if (lstatSync(at).isSymbolicLink()) return true;
    } catch {
      return false;
    }
  }
  return false;
}

function removeSource(root: string, raw: unknown): UiAnswer {
  const parsed = startSourceRemove.safeParse(raw);
  if (!parsed.success) return { status: 400, body: { error: 'invalid' } };
  try {
    const { path, skip } = sourcePath(parsed.data.path);
    if (skip || linked(root, path)) return { status: 400, body: { error: 'invalid' } };
    rmSync(join(root, SOURCES_DIR, path), { recursive: true, force: true });
    return { status: 200, body: startSourcesAnswer.parse({ files: listed(root) }) };
  } catch (cause) {
    if (cause instanceof SourcesRefused)
      return { status: 400, body: sourcesRefusal.parse({ error: cause.message }) };
    throw cause;
  }
}

export function startSourcesRoutes(root: string): UiRoute[] {
  return [
    {
      // Whoever may read the studio's chats sees the files and the idea, as they see the brief.
      method: 'GET',
      path: '/api/studio/sources',
      right: 'read:chats',
      handle: () => ({
        status: 200,
        body: startSourcesAnswer.parse({
          files: listed(root),
          // A GET changes nothing: the idea is removed only by /started. Its text is shown to whoever
          // may read the studio's chats, as the brief it becomes is; after the start it is not shown.
          idea: briefStarted(root) ? undefined : readIdea(root),
        }),
      }),
    },
    {
      method: 'POST',
      path: '/api/studio/sources',
      right: 'build',
      origin: true,
      handle: beforeStart(root, async (request) => {
        const added = await bringSources(root, request);
        if (added.status !== 200) return added;
        const body = startSourcesAdded.parse({ ...(added.body as object), files: listed(root) });
        return { status: 200, body };
      }),
    },
    {
      method: 'POST',
      path: '/api/studio/sources/remove',
      right: 'build',
      origin: true,
      handle: beforeStart(root, async (request) =>
        removeSource(root, await request.body().catch(() => undefined)),
      ),
    },
    {
      // After the brief's first send: the idea is removed only once the brief has really started.
      method: 'POST',
      path: '/api/studio/sources/started',
      right: 'build',
      origin: true,
      handle: () => ({ status: 200, body: { ok: forgetIdea(root) } }),
    },
  ];
}
