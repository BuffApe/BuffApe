// The top bar's community controls, after the panel button: the version chip (C3), the problem flag
// (C9) and the heart (C4). Each lives in its own file so the slices that build them share none.
import { HeartButton } from './HeartButton.tsx';
import { ReportFlag } from './ReportFlag.tsx';
import { VersionChip } from './VersionChip.tsx';

export function TopCommunity() {
  return (
    <>
      <VersionChip />
      <ReportFlag />
      <HeartButton />
    </>
  );
}
