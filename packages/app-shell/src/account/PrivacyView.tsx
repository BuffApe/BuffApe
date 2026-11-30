import { useT } from '@buffcore/i18n/react';
import { ActionBar, Banner, Button, Chip, Text, useTextDir } from '@buffcore/ui';
import { AccountFrame, type Asking, AskSheet, Section, useDate } from './parts.tsx';

/**
 * The newest export (`GET /v1/accounts/:accountId/privacy/requests`): none yet, being made,
 * ready until `expiresAt`, expired, or failed with nothing changed.
 */
export type ExportState =
  | { status: 'none' | 'waiting' | 'failed' }
  | { status: 'ready' | 'expired'; expiresAt: string };

export interface PrivacyViewProps {
  export: ExportState;
  /** Ask for a copy (`POST /v1/accounts/:accountId/privacy/exports`). */
  onExport: () => void;
  /** Download the ready copy (`EXPORT_DOWNLOAD_PATH`, signed in). */
  onDownload: () => void;
  /** The product's hold before a deletion runs (`privacy.holdDays`). */
  holdDays: number;
  /** The account's deletion waiting in its hold: it runs then, unless cancelled. */
  deletion?: { holdUntil: string };
  /** Ask before deleting. */
  onDelete: () => void;
  /** Present while asking "Delete the account?" (`POST …/privacy/deletions` on yes). */
  deleting?: Asking;
  /** Keep the account (`POST /v1/privacy/requests/:requestId/cancel`). */
  onCancelDeletion: () => void;
  /** The answer was `sign_in_again`: asking needs a sign-in in the last few minutes. */
  signInAgain?: { onSignIn: () => void; onClose: () => void };
  /** What is on its way: the button shows it. */
  busy?: 'export' | 'download' | 'cancel';
  onBack: () => void;
}

/** The app's privacy screen (`/account/privacy`): a copy of the account's data, and deletion. */
export function PrivacyView(props: PrivacyViewProps) {
  const { holdDays, deletion, onDelete, deleting, onCancelDeletion, signInAgain } = props;
  const { busy, onBack } = props;
  const t = useT();
  const textDir = useTextDir();
  const date = useDate();
  return (
    <AccountFrame
      title={t('shell.account.privacy.title')}
      onBack={onBack}
      actionBar={
        deletion ? (
          <ActionBar
            primary={
              <Button icon="undo-2" onPress={onCancelDeletion} loading={busy === 'cancel'}>
                {t('shell.account.privacy.cancel')}
              </Button>
            }
          />
        ) : undefined
      }
    >
      {deletion ? (
        <Banner
          tone="attention"
          icon="clock"
          title={t('shell.account.privacy.held', { date: date(deletion.holdUntil) })}
        >
          {t('shell.account.privacy.heldBody')}
        </Banner>
      ) : null}
      <ExportSection {...props} />
      {deletion ? null : (
        <Section title={t('shell.account.privacy.delete')}>
          <Text {...textDir}>{t('shell.account.privacy.deleteIntro', { days: holdDays })}</Text>
          <Button variant="secondary" icon="trash-2" onPress={onDelete}>
            {t('shell.account.privacy.delete')}
          </Button>
        </Section>
      )}
      {deleting ? (
        <AskSheet
          title={t('shell.account.privacy.deleteAsk')}
          confirm={t('shell.account.privacy.deleteConfirm')}
          asking={deleting}
        >
          <Text {...textDir}>{t('shell.account.privacy.deleteAskBody', { days: holdDays })}</Text>
        </AskSheet>
      ) : null}
      {signInAgain ? (
        <AskSheet
          title={t('shell.account.privacy.signInTitle')}
          confirm={t('shell.account.privacy.signIn')}
          cancel={t('shell.account.privacy.notNow')}
          asking={{ onConfirm: signInAgain.onSignIn, onCancel: signInAgain.onClose }}
        >
          <Text {...textDir}>{t('shell.account.privacy.signInBody')}</Text>
        </AskSheet>
      ) : null}
    </AccountFrame>
  );
}

/** A copy of the data: ask, being made, ready to download until a date, expired. */
function ExportSection(props: PrivacyViewProps) {
  const { export: state, onExport, onDownload, busy, deletion } = props;
  const t = useT();
  const textDir = useTextDir();
  const date = useDate();
  const ask = (
    <Button variant="secondary" icon="file-text" onPress={onExport} loading={busy === 'export'}>
      {t('shell.account.privacy.ask')}
    </Button>
  );
  const body = {
    none: [t('shell.account.privacy.copyIntro'), ask],
    waiting: [
      t('shell.account.privacy.waiting'),
      <Chip key="chip" tone="info" icon="clock">
        {t('shell.account.privacy.making')}
      </Chip>,
    ],
    failed: [t('shell.account.privacy.failed'), ask],
    ready: [
      'expiresAt' in state ? t('shell.account.privacy.ready', { date: date(state.expiresAt) }) : '',
      <Button
        key="download"
        variant={deletion ? 'secondary' : 'primary'}
        icon="download"
        onPress={onDownload}
        loading={busy === 'download'}
      >
        {t('shell.account.privacy.download')}
      </Button>,
    ],
    expired: [
      'expiresAt' in state
        ? t('shell.account.privacy.expired', { date: date(state.expiresAt) })
        : '',
      ask,
    ],
  }[state.status];
  const [words, action] = body;
  return (
    <Section title={t('shell.account.privacy.copy')}>
      <Text {...textDir}>{words}</Text>
      {action}
    </Section>
  );
}
