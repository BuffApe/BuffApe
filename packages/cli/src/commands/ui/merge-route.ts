import type { Viewer } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { t } from '../change-merge.en.ts';
import {
  defaultMergeTools,
  type MergeTools,
  mergeMigrationClash,
  mergeOne,
  removeWorktree,
} from '../change-merge.ts';
import { hostGit } from '../safe-git.ts';
import { sweepAfterMerge } from '../worktree-sweep.ts';
import { hostMergeAuthority } from './approval-artifact.ts';
import { authorityFor, authorityMessage } from './approval-authority.ts';
import { catchUpOne } from './catch-up.ts';
import { mergeContext, mergeT, mergeWaiting } from './merge-authority.ts';
import { delegatedTools, waitingMerge } from './merge-delegation.ts';
import { factsChanged } from './merge-events.ts';
import { MergePublicationLockError } from './merge-hold.ts';
import { mergePreviewRoutes } from './merge-preview-route.ts';
import { beginLocalMerge, endLocalMerge } from './merge-record.ts';
import { withdrawMerge } from './merge-withdraw.ts';
import { checkAfterMerge } from './post-merge.ts';
import type { UiRequest, UiRoute } from './routes.ts';
import { identityEnv } from './save-git.ts';
import { mergeView } from './snapshot-view.ts';

export const mergeBody = z.strictObject({ change: z.string().regex(/^C-\d{3,}$/) });
export const worktreeBody = mergeBody.extend({ action: z.enum(['remove', 'catch-up']) });

/** Scope the viewer's name to these Git children; never change the host's config or environment. */
export function viewerMergeTools(viewer: Pick<Viewer, 'name' | 'email'>): MergeTools {
  return {
    git: async (cwd, args, maxBuffer, input) =>
      (await hostGit(cwd, args, { maxBuffer, input, env: identityEnv(viewer) })).trim(),
    check: defaultMergeTools.check,
  };
}

/** Person-only doors, guarded by the server. No MCP tool is registered. */
export function mergeRoutes(root: string): UiRoute[] {
  return [
    personMergeRoute(root),
    ...mergePreviewRoutes(root),
    {
      // A person ends a wait the host never answered, so it cannot hold Autopilot for good.
      method: 'POST',
      path: '/api/merge/withdraw',
      right: 'build',
      handle: async ({ body }) => {
        const parsed = mergeBody.safeParse(await body());
        if (!parsed.success) return { status: 400, body: { error: t('change.merge.invalid') } };
        const done = await withdrawMerge(root, parsed.data.change).catch(() => false);
        return done
          ? { status: 200, body: { ok: true, detail: mergeT('ui.merge.withdrawn') } }
          : { status: 409, body: { ok: false, detail: mergeT('ui.merge.notWithdrawn') } };
      },
    },
    {
      method: 'POST',
      path: '/api/worktree',
      right: 'build',
      handle: async ({ body, identity, hosted }) => {
        const parsed = worktreeBody.safeParse(await body());
        if (!parsed.success) return { status: 400, body: { error: t('change.merge.invalid') } };
        const viewer = hosted ? identity?.viewer : undefined;
        const result =
          parsed.data.action === 'catch-up'
            ? await catchUpOne(root, parsed.data.change, undefined, viewer)
            : await removeWorktree(root, parsed.data.change);
        return { status: result.ok ? 200 : 409, body: mergeView(result) };
      },
    },
  ];
}

function personMergeRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: '/api/merge',
    right: 'build',
    handle: async (request) => {
      const parsed = mergeBody.safeParse(await request.body());
      if (!parsed.success) return { status: 400, body: { error: t('change.merge.invalid') } };
      const { change } = parsed.data;
      const detail = await mergeMigrationClash(root, change);
      if (detail) return { status: 409, body: { ok: false, reason: 'conflict', detail } };
      const { merge, mergeTimeoutMs, identity, hosted } = request;
      const delegate = mergeContext({ merge, mergeTimeoutMs, identity, hosted });
      try {
        if (await waitingMerge(root, change, Boolean(merge), delegate?.timeout, true))
          return { status: 202, body: mergeWaiting() };
      } catch (error) {
        if (!(error instanceof MergePublicationLockError)) throw error;
        return { status: 409, body: { ok: false, reason: 'held', detail: error.message } };
      }
      let began = false;
      // A second click sees the running state. Record it once the read-only migration check passes.
      const beforeLock = (head: string) => {
        began = beginLocalMerge(root, change, head);
        return began;
      };
      let refused: string | undefined;
      try {
        const answer = await personMerge(root, change, request, delegate, beforeLock);
        refused = answer.status === 409 ? detailOf(answer.body) : undefined;
        return answer;
      } finally {
        // Kept for a page that reloaded meanwhile; cleared by the next merge or by a merge that went through.
        if (began) endLocalMerge(root, change, undefined, refused);
        // A merge changes main's checkout: its level and unsaved files are read again.
        factsChanged('levels', 'unsaved');
      }
    },
  };
}

const detailOf = (body: object) =>
  'detail' in body && typeof body.detail === 'string' ? body.detail : undefined;

async function personMerge(
  root: string,
  change: string,
  { identity, hosted, approval, stop, signal, level }: UiRequest,
  delegate: ReturnType<typeof mergeContext>,
  beforeLock: NonNullable<MergeTools['beforeLock']>,
) {
  // Only the studio closing stops a merge: a closed connection does not.
  const ends = stop ?? signal;
  const tools = delegatedTools(
    root,
    {
      ...(hosted && identity ? viewerMergeTools(identity.viewer) : defaultMergeTools),
      signal: ends,
      beforeLock,
    },
    delegate,
    ends,
    () => true,
    true,
  );
  const context = authorityFor({ identity, approval });
  const authority = context ? hostMergeAuthority(context) : undefined;
  const result = await checkAfterMerge(
    root,
    await mergeOne(root, change, tools, authority, level),
    undefined,
    ends,
    change,
  );
  if (result.ok) sweepAfterMerge(root);
  return {
    status: result.ok ? 200 : result.status === 'pending' ? 202 : 409,
    body:
      !result.ok && authority?.code
        ? { ...result, code: authority.code, detail: authorityMessage(authority.code) }
        : mergeView(result),
  };
}
