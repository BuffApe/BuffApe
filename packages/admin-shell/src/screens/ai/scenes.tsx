// The v0.4 AI › Profiles and AI › Usage and costs views for prototype scenes, with publishing and
// rolling back asking first. Development only: exported through `@buffcore/admin-shell/prototype`.
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import type { ConfirmWords } from '../content/confirms.ts';
import { ProfileHistoryView, type ProfileHistoryViewProps } from './ProfileHistoryView.tsx';
import { useProfileConfirms } from './profile-confirms.ts';
import { ReplayView, type ReplayViewProps } from './ReplayView.tsx';

export { AiProfilesView } from './AiProfilesView.tsx';
export { AiUsageView } from './AiUsageView.tsx';
export { ProfileDraftView } from './ProfileDraftView.tsx';
export type * from './profile-types.ts';
export { ProfileHistoryView, ReplayView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

function Asking({ words }: { words: ConfirmWords }) {
  return (
    <ConfirmDialog
      title={words.title}
      changes={words.changes}
      ok={words.ok}
      {...(words.undo ? { undo: words.undo } : {})}
      {...(words.danger ? { danger: true } : {})}
      onOk={noop}
      onCancel={noop}
    />
  );
}

/** The replay comparison asking before its draft is published. */
export function ProfilePublishAsking(props: ReplayViewProps) {
  const confirms = useProfileConfirms();
  const { comparison: c } = props;
  return (
    <ReplayView
      {...props}
      overlay={<Asking words={confirms.publish(c.purpose, c.draft, c.published)} />}
    />
  );
}

/** A purpose's history asking before it rolls back to the version published before. */
export function ProfileRollBackAsking(props: ProfileHistoryViewProps) {
  const confirms = useProfileConfirms();
  const published = props.versions.find((v) => v.state === 'published');
  const previous = props.versions.find((v) => v.state === 'previous');
  return (
    <ProfileHistoryView
      {...props}
      overlay={
        published &&
        previous && <Asking words={confirms.rollBack(props.purpose, published, previous)} />
      }
    />
  );
}
