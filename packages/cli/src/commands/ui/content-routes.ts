// The studio's Content place (CT14): what the product publishes, read from its composition and this
// computer's development database. The read is publish's own (`publish.studio` in the
// composition's registries), so the CLI needs no dependency on it; a product without publish reads
// as no pieces. Every read and draft runs in a fresh child (`content-child-run.ts`), so the
// product's newer code is always what is read, on Check again or a reload alike. A piece is added
// with `ape add` (the page shows the command). Development only: with `APE_ENV` anything else every
// route refuses (an unreadable `.env` answers 503), before the product is opened, so no starter
// draft is made and no check runs there.
import type { CoreEnv } from '@buffcore/config';
import { z } from 'zod';
import { findRoot, loadEnv } from '../../project.ts';
import { installedAt, readPackage, surfacesOf } from '../extension/surfaces.ts';
import { hostGit } from '../safe-git.ts';
import {
  type ContentChildAnswer,
  type ContentChildOptions,
  type ContentJob,
  runContentChild,
} from './content-child-run.ts';
import type { UiAnswer, UiRoute } from './routes.ts';

/** The pieces the Content place knows. */
export const PIECES = ['docs', 'blog', 'site', 'publish'] as const;
export type Piece = (typeof PIECES)[number];

export interface ContentDeps extends ContentChildOptions {
  env?: () => Pick<CoreEnv, 'APE_ENV'>;
  version?: (root: string, piece: Piece) => string | null;
  /** The checkout's branch, for the change page's line. */
  branch?: (root: string) => Promise<string | null>;
}

/** The installed version of a piece's package, or null. */
function realVersion(root: string, piece: Piece): string | null {
  const dir = installedAt(`@buffcore/${piece}`, surfacesOf(root).api);
  return (dir && readPackage(dir).version) || null;
}

const realBranch = (root: string) =>
  hostGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']).then(
    (out) => out.trim() || null,
    () => null,
  );

const draftBody = z
  .object({ template: z.string().regex(/^[a-z][a-z0-9_]*\.[a-z0-9_.-]+$/) })
  .strict();

const failed = (status: number, error: string, detail?: unknown): UiAnswer => ({
  status,
  body: { error, ...(detail instanceof Error ? { message: detail.message } : {}) },
});

export function contentRoutes(root = findRoot(), deps: ContentDeps = {}): UiRoute[] {
  const run = (job: ContentJob) => runContentChild(root, job, deps);
  // Reads that overlap share one child; each new read starts a fresh one.
  let reading: Promise<ContentChildAnswer> | undefined;
  const read = () => {
    reading ??= run({ job: 'read' }).finally(() => {
      reading = undefined;
    });
    return reading;
  };
  const version = deps.version ?? realVersion;
  const env = deps.env ?? (() => loadEnv(root));
  // The same check as a migration turn's: development (or a test) only.
  const development =
    (handle: UiRoute['handle']): UiRoute['handle'] =>
    async (request) => {
      let APE_ENV: string | undefined;
      try {
        ({ APE_ENV } = env());
      } catch (error) {
        return failed(503, 'unavailable', error);
      }
      if (APE_ENV !== 'development' && APE_ENV !== 'test') return failed(403, 'development_only');
      return handle(request);
    };
  return [
    {
      method: 'GET',
      path: '/api/content',
      right: 'read:runs',
      handle: development(async () => {
        const answer = await read();
        if (!answer.ok)
          return failed(503, 'unavailable', new Error(answer.message ?? answer.stage));
        const installed = PIECES.filter((p) => answer.installed?.includes(p));
        return {
          status: 200,
          body: {
            installed: installed.map((key) => ({ key, version: version(root, key) })),
            available: PIECES.filter((p) => !installed.includes(p)),
            branch: await (deps.branch ?? realBranch)(root),
            adminUrl: answer.adminUrl,
            content: answer.content ?? null,
          },
        };
      }),
    },
    {
      method: 'POST',
      path: '/api/content/draft',
      right: 'build',
      origin: true,
      handle: development(async (request) => {
        const body = draftBody.safeParse(await request.body());
        if (!body.success) return failed(400, 'invalid');
        const answer = await run({ job: 'draft', template: body.data.template });
        if (!answer.ok)
          return answer.stage === 'none'
            ? failed(404, 'no_publish')
            : failed(409, 'draft_failed', new Error(answer.message ?? answer.stage));
        const url = new URL(`/ext/publish?record=${answer.itemId}`, answer.adminUrl);
        return { status: 200, body: { itemId: answer.itemId, path: answer.path, url: url.href } };
      }),
    },
  ];
}
