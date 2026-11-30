import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Approval,
  approvalHolds,
  type PrototypeVersions,
} from '@buffcore/contracts/approvals';
import type { StudioState, WorkFacts } from '@buffcore/contracts/workbench';
import { themes } from '@buffcore/tokens';
import { loadTheme } from '../design/sources.ts';
import { themeSources } from '../design/theme-sources.ts';
import type { MergeAuthority } from '../prototype/merge-approval.ts';
import { ever, mayReplace } from '../prototype/supersede.ts';
import {
  type ApprovalArtifact,
  type ApprovalContext,
  approvalBound,
  authorityUnknown,
  judge,
  sameArtifact,
} from './approval-authority.ts';
import { authorityGit } from './authority-git.ts';
import { brandFingerprint } from './brand-approval.ts';
import { prototypeArtifact, verifiedHead } from './prototype-approval-artifact.ts';
import { authorityVersion, studioVersions } from './studio-versions.ts';

export { prototypeArtifact, verifiedHead };

export const releaseArtifact = (root: string): ApprovalArtifact => {
  const commit = verifiedHead(root);
  return { kind: 'release', version: null, commit, fingerprint: commit };
};

/** Resolve through FU23, then keep a synchronous guard at the server's approval doors. */
export async function brandResolver(
  root: string,
  direction?: string,
): Promise<() => ApprovalArtifact> {
  try {
    const commit = verifiedHead(root);
    const sources = themeSources(root);
    const design = () =>
      readFileSync(join(root, 'design/DESIGN.md'), 'utf8').replace(/\r\n/g, '\n');
    const words = design();
    for (const [name, text] of [...Object.entries(sources.files), ['DESIGN.md', words]]) {
      const committed = authorityGit(root, ['show', `${commit}:./design/${name}`]).replace(
        /\r\n/g,
        '\n',
      );
      if (committed !== text) throw new Error();
    }
    const theme = await loadTheme(root, sources);
    const base = theme.extends ?? theme.key;
    if (!Object.hasOwn(themes, base) || (direction !== undefined && base !== direction))
      throw new Error();
    if (design() !== words) throw new Error();
    const fingerprint = await brandFingerprint(root, base as keyof typeof themes, {
      theme,
      sources,
    });
    const artifact: ApprovalArtifact = { kind: 'brand', version: null, commit, fingerprint };
    const resolve = () => {
      if (
        verifiedHead(root) !== commit ||
        themeSources(root).hash !== sources.hash ||
        design() !== words
      )
        throw new Error();
      return artifact;
    };
    resolve();
    return resolve;
  } catch {
    return () => {
      throw new Error();
    };
  }
}

/** Discover an effective version through the host, never through the local approved pointer. */
export async function hostedVersions(
  root: string,
  record: PrototypeVersions,
  context: ApprovalContext,
  refusal?: (code: string) => void,
): Promise<PrototypeVersions> {
  const bare = { change: record.change, versions: record.versions };
  try {
    const before = JSON.stringify(authorityVersion(root, record.change).versions);
    const granted: {
      version: number;
      approval: NonNullable<PrototypeVersions['approved']>['approval'];
      artifact: ApprovalArtifact;
    }[] = [];
    let pending: PrototypeVersions['pending'];
    for (const version of record.versions) {
      const resolve = () => prototypeArtifact(root, record.change, version.version);
      const answer = await judge(context, resolve, 'check');
      if (!answer.allowed) refusal?.(answer.code);
      if (authorityUnknown(answer)) return bare;
      // Only a grant that holds under its rule is in force: a partial round displaces nothing.
      if (answer.allowed && answer.approval && approvalHolds(answer.approval, ever))
        granted.push({ version: version.version, approval: answer.approval, artifact: resolve() });
      // The newest version's partial round only counts its signatures (the Work page says "1 of 2").
      else if (answer.allowed && answer.approval && version === record.versions.at(-1))
        pending = { version: version.version, approval: answer.approval };
    }
    // A later grant replaces the one before as the local record does (supersede.ts: a person's
    // gives way to people only); two approvals of one snapshot are ambiguous.
    let chosen: (typeof granted)[number] | undefined;
    for (const entry of granted)
      if (!chosen || mayReplace(chosen.approval, entry.approval)) chosen = entry;
    if (
      !chosen ||
      granted.some(
        (other) =>
          other !== chosen &&
          other.artifact.commit === chosen.artifact.commit &&
          other.artifact.fingerprint === chosen.artifact.fingerprint,
      ) ||
      before !== JSON.stringify(authorityVersion(root, record.change).versions)
    )
      return bare;
    if (!sameArtifact(chosen.artifact, prototypeArtifact(root, record.change, chosen.version)))
      return bare;
    return {
      ...bare,
      approved: { version: chosen.version, approval: chosen.approval },
      ...(pending ? { pending } : {}),
    };
  } catch {
    refusal?.('approval_artifact_changed');
    return bare;
  }
}

function stillBound(root: string, approval: Approval, resolve: () => ApprovalArtifact): boolean {
  try {
    return approvalBound(approval, resolve(), root);
  } catch {
    return false;
  }
}

/** Only checked projections reach existing views; the wire format needs no host-only fields. */
export async function authorityStudio(
  root: string,
  state: Pick<StudioState, 'plan' | 'work'>,
  context: ApprovalContext,
): Promise<Pick<StudioState, 'plan' | 'work' | 'versions'>> {
  const resolveBrand = state.plan ? await brandResolver(root, state.plan.theme) : undefined;
  const brand = resolveBrand && (await judge(context, resolveBrand, 'check', root));
  let checkedBrand = brand?.allowed ? brand.approval : null;
  if (checkedBrand?.signatures[0]?.fingerprint !== state.plan?.themeFingerprint)
    checkedBrand = null;
  const records = studioVersions(
    root,
    true,
    state.plan?.changes.map((entry) => entry.id),
  );
  const versions: NonNullable<StudioState['versions']> = [];
  for (const record of records)
    versions.push(record.approvalRefusal ? record : await hostedVersions(root, record, context));
  if (checkedBrand && (!resolveBrand || !stillBound(root, checkedBrand, resolveBrand)))
    checkedBrand = null;
  for (const record of versions) {
    const approved = record.approved;
    if (
      approved &&
      (!stillBound(root, approved.approval, () =>
        prototypeArtifact(root, record.change, approved.version),
      ) ||
        JSON.stringify(record.versions) !==
          JSON.stringify(authorityVersion(root, record.change).versions))
    )
      delete record.approved;
  }
  const autopilot = state.work && currentChoices(state.work, checkedBrand, versions);
  return {
    ...state,
    versions,
    ...(state.plan ? { plan: { ...state.plan, brand: checkedBrand } } : {}),
    ...(state.work ? { work: { ...state.work, ...(autopilot ? { autopilot } : {}) } } : {}),
  };
}

function currentChoices(work: WorkFacts, brand: Approval | null, versions: PrototypeVersions[]) {
  return work.autopilot?.filter((choice) => {
    const approval =
      choice.step === 'brand'
        ? brand
        : choice.step === 'prototype'
          ? versions.find(
              (v) => v.change === choice.change && v.approved?.version === choice.version,
            )?.approved?.approval
          : undefined;
    return (
      !['brand', 'prototype'].includes(choice.step) ||
      !!approval?.signatures.some(
        (s) =>
          s.agent === choice.agent &&
          s.by === choice.by &&
          (choice.step !== 'brand' || s.fingerprint.startsWith(`${choice.direction}:`)),
      )
    );
  });
}

/** Pin identity, never a positive verdict: each merge boundary asks the host anew. */
export function hostMergeAuthority(context: ApprovalContext): MergeAuthority {
  let pinned: ApprovalArtifact | undefined;
  let current: (() => boolean) | undefined;
  let last: { root: string; change: string } | undefined;
  const gate: MergeAuthority = {
    async check(root, change) {
      last = { root, change };
      try {
        gate.code = 'approval_authority_invalid';
        const record = await hostedVersions(
          root,
          authorityVersion(root, change),
          context,
          (code) => {
            gate.code = code;
          },
        );
        if (!record.approved) return false;
        const version = record.approved.version;
        const resolve = () => prototypeArtifact(root, change, version, true);
        gate.code = 'approval_artifact_changed';
        const selected = resolve();
        if (pinned && !sameArtifact(pinned, selected)) return false;
        pinned ??= selected;
        const versions = JSON.stringify(record.versions);
        current = () =>
          sameArtifact(selected, resolve()) &&
          versions === JSON.stringify(authorityVersion(root, change).versions);
        if (!current()) return false;
        delete gate.code;
        return true;
      } catch {
        gate.code = 'approval_artifact_changed';
        return false;
      }
    },
    current() {
      try {
        if (current?.() === true) return true;
      } catch {
        // An unreadable artifact is changed, never a retained grant.
      }
      gate.code = 'approval_artifact_changed';
      return false;
    },
    refresh: () => (last ? gate.check(last.root, last.change) : Promise.resolve(false)),
  };
  return gate;
}
