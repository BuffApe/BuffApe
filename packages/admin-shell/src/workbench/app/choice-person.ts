import type { Viewer } from '@buffcore/contracts/workbench';

/** Missing identity is not evidence that a recorded choice was made for this viewer. */
export const choiceForViewer = (by: string, viewer?: Viewer): boolean =>
  !!viewer && (viewer.email ?? viewer.name) === by;

/** A hosted viewer's rights are a list, and the approve route needs the named one. */
export const missingApproval = (
  viewer: Viewer | undefined,
  right: 'approve:brand' | 'approve:prototype',
): 'approve' | undefined =>
  Array.isArray(viewer?.rights) && !viewer.rights.includes(right) ? 'approve' : undefined;
