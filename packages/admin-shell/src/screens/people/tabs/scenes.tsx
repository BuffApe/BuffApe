// An account's v0.5 tabs (Devices, Consent, Privacy, Messages) for prototype scenes (version C),
// each shown on the account's page under its tab, with the questions asked first and a failure
// each. Development only: exported through `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { ConfirmDialog } from '../../../components/ConfirmDialog.tsx';
import { Page } from '../../../components/Page.tsx';
import { ErrorState, useDescribeError } from '../../../components/states.tsx';
import { Tabs } from '../../../components/Tabs.tsx';
import type { ConfirmWords } from '../../content/confirms.ts';
import { ConsentView, type ConsentViewProps } from './ConsentView.tsx';
import { usePeopleConfirms } from './confirms.ts';
import { DevicesView, type DevicesViewProps } from './DevicesView.tsx';
import { MessagesView, type MessagesViewProps } from './MessagesView.tsx';
import { PrivacyView, type PrivacyViewProps } from './PrivacyView.tsx';

export type * from './types.ts';
export { ConsentView, DevicesView, MessagesView, PrivacyView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

const TABS = ['devices', 'consent', 'privacy', 'messages'] as const;
type Tab = (typeof TABS)[number];

/** The account the tab is on: its page title. */
export interface AccountFrame {
  displayId: string;
}

/** The account's page (opening it is recorded) with `tab` open. */
function OnAccount({ displayId, tab, children }: AccountFrame & { tab: Tab; children: ReactNode }) {
  const t = useT();
  return (
    <Page
      audit
      title={displayId}
      actions={
        <Button variant="ghost" icon="arrow-left" onClick={noop}>
          {t('admin.people.accounts.back')}
        </Button>
      }
    >
      <Tabs
        label={t('admin.people.accounts.tabs')}
        tabs={[
          ['', t('admin.people.details')],
          ...TABS.map((key) => [key, t(`admin.people.tabs.${key}`)] as const),
        ]}
        value={tab}
        onChange={noop}
      />
      {children}
    </Page>
  );
}

function Asking({ words, error }: { words: ConfirmWords; error?: string }) {
  return (
    <ConfirmDialog
      title={words.title}
      changes={words.changes}
      ok={words.ok}
      {...(words.undo ? { undo: words.undo } : {})}
      {...(words.danger ? { danger: true } : {})}
      {...(error ? { error } : {})}
      onOk={noop}
      onCancel={noop}
    />
  );
}

/** The list couldn't be read: what failed, and a way to try again. */
function Unreadable() {
  return <ErrorState error={new TypeError('Failed to fetch')} onRetry={noop} />;
}

/** Devices, asking before `removing` goes (and saying why it failed, when `failed`). */
export function AccountDevicesTab({
  displayId,
  removing,
  failed,
  ...view
}: DevicesViewProps & AccountFrame & { removing?: string; failed?: boolean }) {
  const confirms = usePeopleConfirms();
  const describe = useDescribeError();
  const device = view.devices.find((d) => d.id === removing);
  return (
    <OnAccount displayId={displayId} tab="devices">
      <DevicesView
        {...view}
        overlay={
          device && (
            <Asking
              words={confirms.remove(device)}
              {...(failed ? { error: describe(new TypeError('Failed to fetch')) } : {})}
            />
          )
        }
      />
    </OnAccount>
  );
}

export function AccountConsentTab({
  displayId,
  unreadable,
  ...view
}: ConsentViewProps & AccountFrame & { unreadable?: boolean }) {
  return (
    <OnAccount displayId={displayId} tab="consent">
      <ConsentView {...view} {...(unreadable ? { state: <Unreadable /> } : {})} />
    </OnAccount>
  );
}

/** Privacy, asking before an export, the account's deletion, or cancelling the request `cancelling`. */
export function AccountPrivacyTab({
  displayId,
  asking,
  cancelling,
  ...view
}: PrivacyViewProps & AccountFrame & { asking?: 'export' | 'delete'; cancelling?: string }) {
  const confirms = usePeopleConfirms();
  const cancel = view.requests.find((r) => r.id === cancelling);
  const words =
    asking === 'export'
      ? confirms.export(view.exportDays)
      : asking === 'delete'
        ? confirms.delete(view.holdDays)
        : cancel && confirms.cancel(cancel);
  return (
    <OnAccount displayId={displayId} tab="privacy">
      <PrivacyView {...view} overlay={words && <Asking words={words} />} />
    </OnAccount>
  );
}

export function AccountMessagesTab({
  displayId,
  unreadable,
  ...view
}: MessagesViewProps & AccountFrame & { unreadable?: boolean }) {
  return (
    <OnAccount displayId={displayId} tab="messages">
      <MessagesView {...view} {...(unreadable ? { state: <Unreadable /> } : {})} />
    </OnAccount>
  );
}
