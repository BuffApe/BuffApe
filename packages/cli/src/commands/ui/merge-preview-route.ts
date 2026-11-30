import {
  mergeHoldBodySchema,
  mergePreviewParamsSchema,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { t } from '../change-merge.en.ts';
import { autoT } from './autopilot-person.ts';
import {
  MergePublicationLockError,
  mergeHeld,
  mergeHoldPath,
  writeMergeHold,
} from './merge-hold.ts';
import { mergePreview } from './merge-preview.ts';
import type { UiRoute } from './routes.ts';

/** Work viewers can inspect a merge. Only the signed-in seat's person can change the hold. */
export function mergePreviewRoutes(root: string): UiRoute[] {
  return [
    {
      method: 'GET',
      path: `${workbenchApi.mergePreview}/:change`,
      right: 'read:runs',
      handle: async ({ params }) => {
        const parsed = mergePreviewParamsSchema.safeParse(params);
        if (!parsed.success) return { status: 400, body: { error: t('change.merge.invalid') } };
        try {
          return { status: 200, body: await mergePreview(root, parsed.data.change) };
        } catch {
          return { status: 409, body: { error: autoT('auto.mergePreviewUnavailable') } };
        }
      },
    },
    {
      method: 'POST',
      path: workbenchApi.mergeHold,
      right: 'settings',
      own: true,
      origin: true,
      handle: async ({ body }) => {
        const parsed = mergeHoldBodySchema.safeParse(await body());
        if (!parsed.success) return { status: 400, body: { error: t('change.merge.invalid') } };
        const path = mergeHoldPath(root);
        try {
          if (path) {
            await writeMergeHold(path, parsed.data.held);
            return { status: 200, body: { held: mergeHeld(path) } };
          }
        } catch (error) {
          if (error instanceof MergePublicationLockError)
            return { status: 409, body: { error: error.message } };
          // The next read reports the persisted state, even if the update could not be made.
        }
        return { status: 409, body: { error: autoT('auto.mergeHoldUnavailable') } };
      },
    },
  ];
}
