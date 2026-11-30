import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { type Comment, commentSchema, newCommentBody } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { plainPath } from './chat/store.ts';
import { en } from './comments.en.ts';
import { es } from './comments.es.ts';
import type { UiRoute } from './routes.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const t = (key: keyof typeof en) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
  );
const querySchema = newCommentBody.pick({ page: true, change: true }).partial();

function folder(root: string): string {
  return plainPath(join(plainPath(join(root, '.ape')), 'comments'));
}

/** Like chats, comments live in the product's gitignored .ape folder, replaced atomically. */
function save(root: string, comment: Comment): void {
  const directory = folder(root);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temp = plainPath(join(directory, `${comment.id}.tmp`));
  const target = plainPath(join(directory, `${comment.id}.json`));
  writeFileSync(temp, JSON.stringify(comment), { flag: 'wx', mode: 0o600 });
  renameSync(temp, target);
}

function read(root: string): Comment[] {
  const directory = folder(root);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    if (!name.endsWith('.json') || !commentSchema.shape.id.safeParse(name.slice(0, -5)).success)
      return [];
    const comment = commentSchema.parse(
      JSON.parse(readFileSync(plainPath(join(directory, name)), 'utf8')),
    );
    return comment.id === name.slice(0, -5) ? [comment] : [];
  });
}

/** Others leave words for the seat's person; no chat or agent consumes these files. */
export function commentRoutes(root: string): UiRoute[] {
  return [
    {
      method: 'POST',
      path: '/api/comments',
      right: 'comment',
      handle: async ({ body, identity }) => {
        const parsed = newCommentBody.safeParse(await body(125_000));
        if (!parsed.success) return { status: 400, body: { error: t('ui.comments.invalid') } };
        const comment = commentSchema.parse({
          ...parsed.data,
          id: randomUUID(),
          by: identity?.viewer.name,
          at: new Date().toISOString(),
        });
        save(root, comment);
        return { status: 201, body: comment };
      },
    },
    {
      method: 'GET',
      path: '/api/comments',
      handle: ({ req }) => {
        const query = querySchema.safeParse(
          Object.fromEntries(new URL(req.url ?? '/', 'http://workbench').searchParams),
        );
        if (!query.success) return { status: 400, body: { error: t('ui.comments.invalid') } };
        const { page, change } = query.data;
        return {
          status: 200,
          body: read(root).filter(
            (c) => (!page || c.page === page) && (!change || c.change === change),
          ),
        };
      },
    },
  ];
}
