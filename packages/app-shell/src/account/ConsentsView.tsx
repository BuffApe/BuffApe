import { useT } from '@buffcore/i18n/react';
import { Button, Chip, SettingRow, Text, useTextDir } from '@buffcore/ui';
import { View } from 'react-native';
import { AccountFrame, type Asking, AskSheet, useDate, Words } from './parts.tsx';

/** A consent record as the member reads it: the kind by its label, people by name. */
export interface ConsentItem {
  id: string;
  /** The kind's name in the reader's language (the product's catalog). */
  label: string;
  /** The profile it is about, by name; absent when it is about the account. */
  about?: string;
  /** A required kind: withdrawing it stops the profile (or the account) being used. */
  required: boolean;
  givenBy: string;
  givenAt: string;
  withdrawnBy?: string;
  withdrawnAt?: string;
}

export interface ConsentsViewProps {
  /** Newest first, withdrawn ones included (`GET /v1/accounts/:accountId/consents`). */
  consents: readonly ConsentItem[];
  /** Ask before withdrawing this one. */
  onWithdraw: (id: string) => void;
  /** Present while asking "Withdraw consent?" (`POST /v1/consents/:consentId/withdraw` on yes). */
  withdrawing?: Asking & { id: string };
  onBack: () => void;
}

/** The consents given in the account, and withdrawing one after saying what it stops. */
export function ConsentsView({ consents, onWithdraw, withdrawing, onBack }: ConsentsViewProps) {
  const t = useT();
  const textDir = useTextDir();
  const date = useDate();
  const asked = consents.find((c) => c.id === withdrawing?.id);
  const aboutOf = (c: ConsentItem) =>
    c.about
      ? t('shell.account.consents.forProfile', { name: c.about })
      : t('shell.account.consents.forAccount');
  return (
    <AccountFrame title={t('shell.account.consents.title')} onBack={onBack}>
      <Text {...textDir}>{t('shell.account.consents.intro')}</Text>
      {consents.length === 0 ? (
        <Text color="text-muted" {...textDir}>
          {t('shell.account.consents.empty')}
        </Text>
      ) : (
        <View>
          {consents.map((c, i) => (
            <SettingRow
              key={c.id}
              first={i === 0}
              icon={c.withdrawnAt ? 'undo-2' : 'shield-check'}
              label={c.label}
              help={
                c.withdrawnAt
                  ? t('shell.account.consents.withdrawnBy', {
                      about: aboutOf(c),
                      name: c.withdrawnBy ?? c.givenBy,
                      date: date(c.withdrawnAt),
                    })
                  : t('shell.account.consents.given', {
                      about: aboutOf(c),
                      name: c.givenBy,
                      date: date(c.givenAt),
                    })
              }
            >
              {c.withdrawnAt ? (
                <Chip size="sm">{t('shell.account.consents.withdrawn')}</Chip>
              ) : (
                <Button size="sm" variant="secondary" onPress={() => onWithdraw(c.id)}>
                  {t('shell.account.consents.withdraw')}
                </Button>
              )}
            </SettingRow>
          ))}
        </View>
      )}
      {withdrawing && asked ? (
        <AskSheet
          title={t('shell.account.consents.ask')}
          confirm={t('shell.account.consents.confirm')}
          asking={withdrawing}
        >
          <Words>
            {[
              !asked.required
                ? t('shell.account.consents.stopsOptional')
                : asked.about
                  ? t('shell.account.consents.stopsProfile', { name: asked.about })
                  : t('shell.account.consents.stopsAccount'),
              t('shell.account.consents.kept'),
            ]}
          </Words>
        </AskSheet>
      ) : null}
    </AccountFrame>
  );
}
