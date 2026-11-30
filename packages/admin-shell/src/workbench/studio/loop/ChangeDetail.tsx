import { SavedPlanDetail } from './SavedPlanDetail.tsx';

/** A change opened from Plan, read-only, built from the approved FU34d drawing. */
export interface ChangeDetail {
  id: string;
  file: string;
  truncated?: boolean;
  goal?: string;
  scope?: readonly string[];
  screens?: readonly string[];
  data?: readonly string[];
  steps: readonly string[];
  checks: readonly string[];
}

export function ChangeDetailView({ detail }: { detail: ChangeDetail }) {
  return (
    <SavedPlanDetail
      kind="change"
      truncated={detail.truncated}
      file={detail.file}
      sections={{ ...detail, goal: detail.goal ? [detail.goal] : [] }}
    />
  );
}
