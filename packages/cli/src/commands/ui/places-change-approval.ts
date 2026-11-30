import { canApprovePlaces, type Viewer } from '@buffcore/contracts/workbench';
import { ApprovalRefusal, ruleT } from '../approval-rules.ts';
import {
  fingerprint,
  type parsePlaces,
  placesText,
  signPlaces,
  unapprovedPlaces,
  withPlacesApproval,
} from '../extension/places-approval.ts';
import { t } from '../extension/places-messages.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import {
  type ApprovalContext,
  authorityFor,
  authorityRefusal,
  judge,
} from './approval-authority.ts';
import { requestRefusal } from './host.ts';
import { HostSaveRefusal, saveRefused } from './host-save.ts';
import { saveChangePlaces } from './places-branch-save.ts';
import {
  isPlacesSigner,
  placesFile,
  placesLocalSigner,
  plannedPlaceApproval,
} from './places-change.ts';
import type { UiAnswer, UiRequest } from './routes.ts';
import { gitFor } from './save-git.ts';
import { savePathReason } from './save-paths.ts';

const conflict = (error: string) => ({ status: 409, body: { error } });
const route = {
  method: 'POST',
  path: '/api/approve',
  right: 'approve:data',
  own: true,
  origin: true,
} as const;

type ReviewedPlaces = Awaited<ReturnType<typeof plannedPlaceApproval>>;

export async function approveChangePlaces(
  root: string,
  change: string,
  source: UiRequest,
): Promise<UiAnswer> {
  const viewer = source.identity?.viewer;
  // The browser uses the signed-in person's session (a separate local token on localhost).
  // A turn's bearer, an MCP credential, or a request from another page carries no such approval.
  if (
    !viewer ||
    !canApprovePlaces(viewer) ||
    source.req.headers.authorization !== undefined ||
    source.req.headers['mcp-protocol-version'] !== undefined ||
    source.req.headers['sec-fetch-site'] !== 'same-origin'
  )
    return { status: 403, body: { error: t('places.person') } };
  const refused = requestRefusal(route, source);
  if (refused) return refused;
  try {
    return await approveReviewedPlaces(root, change, source, viewer);
  } catch (error) {
    if (error instanceof HostSaveRefusal) return { status: 409, body: error.result() };
    return conflict(
      error instanceof ApprovalRefusal || error instanceof VersionRefusal
        ? error.message
        : t('studio.loop.design.approveFailed'),
    );
  }
}

function currentCheck({ target, current }: ReviewedPlaces, signal?: AbortSignal) {
  const git = gitFor(target.path);
  const config = 'buffcore.config.ts';
  return async () => {
    if (signal?.aborted || !(await current())) throw saveRefused('save_artifact_changed');
    const unsafe = savePathReason(target.path, [config, placesFile]);
    if (unsafe) throw new VersionRefusal(unsafe);
    if ((await git(['status', '--porcelain=v1', '--', config])).trim())
      throw new ApprovalRefusal(t('places.stale'));
  };
}

async function collectHostSignatures(
  context: ApprovalContext,
  { target, pending, rule }: ReviewedPlaces,
  record: ReturnType<typeof parsePlaces>,
): Promise<UiAnswer | undefined> {
  const answers = await Promise.all(
    pending.map((place) =>
      judge(
        context,
        () => ({
          kind: 'places',
          version: null,
          commit: target.head,
          fingerprint: fingerprint(place),
        }),
        'approve',
      ),
    ),
  );
  for (const answer of answers) {
    if (!answer.allowed) return authorityRefusal(answer.code);
    if (!answer.approval) return { status: 202, body: null };
    if (JSON.stringify(answer.approval.rule) !== JSON.stringify(rule))
      return conflict(ruleT('approvals.artifact'));
    withPlacesApproval(target.path, answer.approval, record);
  }
}

async function approveReviewedPlaces(
  root: string,
  change: string,
  source: UiRequest,
  viewer: Viewer,
) {
  const reviewed = await plannedPlaceApproval(root, change);
  const { target, pending, revision, rule, record, committed } = reviewed;
  const [first] = pending;
  if (!first || !record) return conflict(t('places.none'));
  if (source.req.headers['if-match'] !== `"${revision}"`) return conflict(t('places.stale'));
  const assertCurrent = currentCheck(reviewed, source.signal);
  await assertCurrent();
  const signer = source.hosted ? (viewer.email ?? viewer.name) : await placesLocalSigner(root);
  const role = source.hosted ? viewer.role : undefined;
  if (rule && !isPlacesSigner(rule, signer, role))
    return { status: 403, body: { error: ruleT('approvals.signer') } };
  const context = authorityFor(source);
  if (context) {
    const refused = await collectHostSignatures(context, reviewed, record);
    if (refused) return refused;
  } else {
    signPlaces(record, pending, { signer, role, commit: target.head, rule });
  }
  await saveChangePlaces({
    root,
    target,
    change,
    before: committed,
    text: placesText(record),
    signer,
    viewer,
    source,
    assertCurrent,
  });
  const [remaining] = unapprovedPlaces(pending, record.approvals, rule);
  const selected = fingerprint(remaining ?? first);
  return {
    status: remaining ? 202 : 200,
    body: record.approvals.findLast(
      (item) =>
        item.signatures[0]?.fingerprint === selected &&
        JSON.stringify(item.rule) === JSON.stringify(rule),
    ),
  };
}
