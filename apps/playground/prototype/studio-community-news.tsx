// Draft C3, now built: the What's new sheet is the studio's own view (VersionNewsView), opened from
// the version chip, and once more after an upgrade as "Now in your studio". The scene gives it the
// releases as the package's `highlights` would (contract 6); taps do nothing.
import { VersionNewsView } from '../../../packages/admin-shell/src/workbench/studio/community/VersionNewsView.tsx';

export interface Release {
  version: string;
  lines: { kind: 'new' | 'better' | 'fixed' | 'security'; text: string }[];
}

export interface NewsProps {
  name: string;
  current: string;
  latest: string;
  /** Every release since the person's, newest first. */
  releases: Release[];
  steps: string[];
  security: boolean;
  /** After an upgrade: the same lines, as "Now in your studio". */
  now: boolean;
}

const tap = () => {};

export function NewsSheet({ name, current, latest, releases, steps, security, now }: NewsProps) {
  return (
    <VersionNewsView
      name={name}
      current={current}
      latest={latest}
      behind={releases.length}
      lines={releases.flatMap((release) => release.lines)}
      steps={steps}
      security={security}
      now={now}
      onClose={tap}
      onUpgrade={tap}
      onNotes={tap}
      onSkip={tap}
    />
  );
}
