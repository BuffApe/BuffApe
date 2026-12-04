// Reopen (S4): a person reopens an AI approval at any level, from the studio or with `ape prototype
// reopen`. Locally the record says who and when, saved in the same isolated commit as an approval.
// Behind a host, the host's approval hook decides (`action: 'reopen'`); one that cannot says so
// plainly. A person's approval is refused before anything is asked or written.
import { z } from 'zod';
import { ApprovalRefusal } from '../approval-rules.ts';
import { t } from '../prototype/messages.ts';
import { requireLegacyChange } from '../prototype/milestone-key.ts';
import { reopenT } from '../prototype/reopen-messages.ts';
import { readVersions, reopenVersion, VersionRefusal } from '../prototype/versions.ts';
import { hostGit } from '../safe-git.ts';
import { hostedVersions } from './approval-artifact.ts';
import { type ApprovalContext, authorityFor } from './approval-authority.ts';
import { HostSaveRefusal, type SaveSource } from './host-save.ts';
import { savePrototypeApproval } from './save-route.ts';
import type { UiRoute } from './server.ts';

const reopenBody = z.strictObject({ change: z.string().regex(/^C-\d{3,}$/) });

/** The held AI approval (a host's grant behind a host), as its artifact, or the refusal. */
async function heldAi(root: string, change: string, context?: ApprovalContext) {
  requireLegacyChange(root, change);
  const record = readVersions(root, change);
  const held = context ? (await hostedVersions(root, record, context)).approved : record.approved;
  const signature = held?.approval.signatures.find((s) => s.ai);
  if (!held || !signature) throw new VersionRefusal(reopenT('reopen.none', { change }));
  return Object.freeze({
    kind: 'prototype' as const,
    version: Object.freeze({ change, version: held.version }),
    commit: signature.commit,
    fingerprint: signature.fingerprint,
  });
}

/** The terminal's and the studio's one write: who and when, in its own isolated commit. */
export async function reopenAndSave(root: string, change: string, by: string, source?: SaveSource) {
  await heldAi(root, change);
  if (!by.trim()) throw new VersionRefusal(t('prototype.identity'));
  const now = new Date();
  return savePrototypeApproval(
    root,
    change,
    (write = true) => reopenVersion(root, change, by, now, write),
    by,
    undefined,
    source,
  );
}

/** How long the host may take to answer a reopen, as `bounded()` allows an approval. */
export const REOPEN_HOST_MS = 5_000;

/** Ask the host to reopen, in one bounded call; a late or ignored answer is never used. */
async function hostedReopen(root: string, change: string, context: ApprovalContext) {
  const artifact = await heldAi(root, change, context);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cannot = { status: 200, body: { reopened: false, error: reopenT('reopen.host') } };
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => {
      controller.abort();
      done(undefined);
    }, REOPEN_HOST_MS);
  });
  const call = Promise.resolve()
    .then(() =>
      context.approval({
        viewer: context.viewer,
        artifact,
        action: 'reopen',
        signal: controller.signal,
      }),
    )
    .catch(() => undefined);
  try {
    const answer = await Promise.race([call, late]);
    return answer?.allowed === true ? { status: 200, body: { reopened: true } } : cannot;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export function reopenRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: '/api/prototype/reopen',
    right: 'approve:prototype',
    handle: async (source) => {
      const { body, identity, hosted, approval } = source;
      const { change } = reopenBody.parse(await body());
      try {
        const context = authorityFor({ identity, approval });
        if (context) return await hostedReopen(root, change, context);
        const by = hosted
          ? (identity?.viewer.email ?? identity?.viewer.name ?? '')
          : (await hostGit(root, ['config', 'user.email']).catch(() => '')).trim();
        return { status: 200, body: await reopenAndSave(root, change, by, source) };
      } catch (error) {
        if (error instanceof HostSaveRefusal) return { status: 409, body: error.result() };
        if (error instanceof VersionRefusal || error instanceof ApprovalRefusal)
          return { status: 409, body: { error: error.message } };
        throw error;
      }
    },
  };
}
