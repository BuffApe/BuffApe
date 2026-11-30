import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApprovalRefusal } from '../approval-rules.ts';
import { readGrants } from '../extension/grants.ts';
import {
  approvePlaces,
  declaredPlaces,
  fingerprint,
  localSigner,
  type Place,
  parsePlaces,
  placesMissing,
  withPlacesApproval,
} from '../extension/places-approval.ts';
import { t } from '../extension/places-messages.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import { verifiedHead } from './approval-artifact.ts';
import type { ApprovalArtifact, ApprovalContext } from './approval-authority.ts';
import { authorityRefusal, judge } from './approval-authority.ts';
import { HostSaveRefusal, type SaveSource, saveRefused } from './host-save.ts';
import type { UiAnswer } from './routes.ts';
import { saveApprovalRecord } from './save-route.ts';

/** Capture grants before the host call, and refuse a grant or commit change while awaiting it. */
async function placesResolver(root: string, place: Place): Promise<() => ApprovalArtifact> {
  const config = () => readFileSync(join(root, 'buffcore.config.ts'), 'utf8');
  const before = config();
  const grants = await readGrants(root);
  if (!declaredPlaces(grants).some((p) => fingerprint(p) === fingerprint(place)))
    throw new ApprovalRefusal(t('places.unknown', { ...place }));
  const artifact: ApprovalArtifact = {
    kind: 'places',
    version: null,
    commit: verifiedHead(root),
    fingerprint: fingerprint(place),
  };
  return () => {
    if (config() !== before || verifiedHead(root) !== artifact.commit)
      throw saveRefused('save_artifact_changed');
    return artifact;
  };
}

export async function placesApproval(
  root: string,
  place: Place,
  signer?: string,
  role?: string,
  context?: ApprovalContext,
  source?: SaveSource,
): Promise<UiAnswer> {
  try {
    const resolve = await placesResolver(root, place);
    const answer = context ? await judge(context, resolve, 'approve') : undefined;
    if (answer && !answer.allowed) return authorityRefusal(answer.code);
    if (answer?.allowed && !answer.approval) return { status: 202, body: null };
    const approved = answer?.allowed ? answer.approval : undefined;
    const by = signer ?? localSigner(root);
    const record = await saveApprovalRecord(
      root,
      'plan/places.json',
      async (_write, committed) => {
        const base = parsePlaces(committed);
        return approved
          ? withPlacesApproval(root, approved, base)
          : await approvePlaces(root, by, role, [place], false, base);
      },
      by,
      undefined,
      source,
      resolve,
    );
    if (approved) return { status: 201, body: approved };
    if (
      placesMissing(root, await readGrants(root)).some((p) => fingerprint(p) === fingerprint(place))
    )
      return { status: 409, body: { error: t('places.waiting') } };
    return { status: 200, body: record };
  } catch (error) {
    if (error instanceof HostSaveRefusal) return { status: 409, body: error.result() };
    return {
      status: 409,
      body: {
        error:
          error instanceof ApprovalRefusal || error instanceof VersionRefusal
            ? error.message
            : t('places.record'),
      },
    };
  }
}
