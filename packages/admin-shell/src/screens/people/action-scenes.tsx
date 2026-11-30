// People's safe actions (v0.6, version P3) for prototype scenes: an account whose member hasn't
// confirmed their address (resend the email check), and a profile, active or paused (pause,
// resume), each with its question asked first. Removing a device asks as v0.5's Devices tab does.
// Development only: exported through `@buffcore/admin-shell/prototype`.
import type { AccountDetail } from '@buffcore/contracts/identity';
import type { Profile } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import type { PeopleTab } from '../../admin-context.ts';
import { Button } from '../../components/Button.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import type { ConfirmWords } from '../content/confirms.ts';
import { AccountView } from './AccountView.tsx';
import { usePeopleActions } from './action-confirms.ts';
import { ProfileView } from './ProfileView.tsx';

/** In a scene, the buttons do nothing. */
const noop = () => {};
const none = () => null;

/** BuffCore's account tabs, by name only: a scene shows Details. */
const accountTabs: PeopleTab[] = ['devices', 'consent', 'privacy', 'messages'].map((key) => ({
  key,
  label: `admin.people.tabs.${key}`,
  screen: none,
}));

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

function Back({ label }: { label: string }) {
  const t = useT();
  return (
    <Button variant="ghost" icon="arrow-left" onClick={noop}>
      {t(label)}
    </Button>
  );
}

export interface AccountSceneProps {
  account: AccountDetail;
  /** Members whose address isn't confirmed. */
  unconfirmed: readonly string[];
  /** The member whose email check is being resent: the question is asked. */
  resending?: string;
}

/** An account's page (opening it is recorded) with the resend action on unconfirmed members. */
export function AccountScene({ account, unconfirmed, resending }: AccountSceneProps) {
  const actions = usePeopleActions();
  const member = account.members.find((m) => m.userId === resending);
  return (
    <Page audit title={account.displayId} actions={<Back label="admin.people.accounts.back" />}>
      <AccountView
        account={account}
        tabs={accountTabs}
        tab={undefined}
        onTab={noop}
        emailCheck={{ unconfirmed, onResend: noop }}
      />
      {member && <Asking words={actions.resend(member)} />}
    </Page>
  );
}

export interface ProfileSceneProps {
  profile: Profile;
  pausedAt: string | null;
  /** Pausing or resuming: the question is asked. */
  asking?: 'pause' | 'resume';
}

/** A profile's page (opening it is recorded), with its access: active or paused. */
export function ProfileScene({ profile, pausedAt, asking }: ProfileSceneProps) {
  const actions = usePeopleActions();
  return (
    <Page audit title={profile.displayId} actions={<Back label="admin.people.profiles.back" />}>
      <ProfileView
        profile={profile}
        tabs={[]}
        tab={undefined}
        onTab={noop}
        onOpenAccount={noop}
        access={{ pausedAt, onPause: noop, onResume: noop }}
      />
      {asking && <Asking words={actions[asking](profile.displayName)} />}
    </Page>
  );
}
