import {
  brandApprovalBody,
  changePlacesApprovalBody,
  compApprovalBodySchema,
} from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { ApprovalRefusal } from '../approval-rules.ts';
import { requireLegacyChange } from '../prototype/milestone-key.ts';
import { brandResolver, prototypeArtifact, releaseArtifact } from './approval-artifact.ts';
import { authorityFor, hostedApproval } from './approval-authority.ts';
import { compApproval, compResolver } from './comp-approval.ts';
import { brandApproval, prototypeApproval } from './loop-approve.ts';
import { placesApproval } from './places-approval.ts';
import { approveChangePlaces } from './places-change-approval.ts';
import { releaseApproval } from './release-approval.ts';
import type { UiRoute } from './routes.ts';
import { snapshotProblem, snapshotTarget } from './snapshot-evidence.ts';

const prototypeBody = z
  .object({
    kind: z.literal('prototype'),
    change: z.string().regex(/^C-\d{3,}$/),
    version: z.number().int().positive(),
  })
  .strict();
const approvalBody = z.union([
  changePlacesApprovalBody,
  z.discriminatedUnion('kind', [
    brandApprovalBody,
    prototypeBody,
    compApprovalBodySchema,
    z.strictObject({ kind: z.literal('release') }),
    z.strictObject({
      kind: z.literal('places'),
      extension: z.string().regex(/^[a-z][a-z0-9]*$/),
      host: z
        .string()
        .min(1)
        .regex(/^[^@\s]+$/),
    }),
  ]),
]);
export function brandApprovalRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: '/api/approve',
    right: 'approve:brand',
    handle: async (source) => {
      const { body, identity, hosted, approval } = source;
      const request = approvalBody.parse(await body());
      if (request.kind === 'places' && 'change' in request)
        return approveChangePlaces(root, request.change, source);
      if (request.kind === 'prototype') {
        try {
          requireLegacyChange(root, request.change);
        } catch (error) {
          if (error instanceof ApprovalRefusal)
            return { status: 409, body: { error: error.message } };
          throw error;
        }
      }
      const context = authorityFor({ identity, approval });
      const signer = hosted ? (identity?.viewer.email ?? identity?.viewer.name) : undefined;
      const role = hosted ? identity?.viewer.role : undefined;
      if (request.kind === 'places')
        return placesApproval(root, request, signer, role, context, source);
      if (request.kind === 'comp')
        return context
          ? hostedApproval(context, await compResolver(root, request.fingerprint))
          : compApproval(root, request.fingerprint, signer, role, undefined, source);
      if (context) {
        if (request.kind === 'brand') {
          const resolve = await brandResolver(root, request.direction);
          return hostedApproval(context, () => {
            const artifact = resolve();
            if (artifact.fingerprint !== request.fingerprint) throw new Error();
            return artifact;
          });
        }
        return hostedApproval(context, () =>
          request.kind === 'release'
            ? releaseForApproval(root)
            : prototypeArtifact(root, request.change, request.version, true, true),
        );
      }
      if (request.kind === 'release') return releaseApproval(root, signer, role);
      if (request.kind === 'prototype')
        return prototypeApproval(root, request, signer, role, undefined, source);
      return brandApproval(
        root,
        request.direction,
        signer,
        role,
        undefined,
        request.fingerprint,
        source,
      );
    },
  };
}

function releaseForApproval(root: string) {
  const target = snapshotTarget(root);
  if (snapshotProblem(target)) throw new Error();
  return releaseArtifact(target.root);
}
