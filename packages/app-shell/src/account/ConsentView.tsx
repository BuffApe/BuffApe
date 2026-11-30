import { useT } from '@buffcore/i18n/react';
import { ActionBar, Banner, Button, OptionList, Text, useTextDir } from '@buffcore/ui';
import type { ReactNode } from 'react';
import { AccountFrame, Section, Words } from './parts.tsx';

/** The legal text as `GET /v1/legal/:key` gives it: its live version in the language read. */
export interface ConsentText {
  title: string;
  /** Plain text; a blank line separates paragraphs. */
  body: string;
  locale: string;
  /** Every language that has a live version. */
  locales: readonly string[];
}

export interface ConsentViewProps {
  text: ConsentText;
  /** Read it in another language that has it. */
  onLocale: (locale: string) => void;
  /** The profile it is about, by name; absent when it is about the account. */
  about?: string;
  /** The product's verification method: its words, or its own component (e.g. a card check). */
  verification?: ReactNode;
  /** Development: BuffCore's `test` method, which passes without a check (refused in production). */
  testMethod?: boolean;
  /** Give it (`POST /v1/accounts/:accountId/consents` with the text's locale and version). */
  onAgree: () => void;
  onBack: () => void;
  busy?: boolean;
  /** `notVerified`: the method didn't pass; `changed`: a newer version went live; `failed`. */
  error?: 'notVerified' | 'changed' | 'failed';
}

/** A language's name in itself: "English", "español". */
const ownName = (code: string) => new Intl.DisplayNames([code], { type: 'language' }).of(code);

/**
 * Consent: the legal text in a language that has it, the product's way to confirm who is
 * agreeing, and "I agree". The record keeps the version and the language read.
 */
export function ConsentView(props: ConsentViewProps) {
  const { text, onLocale, about, verification, testMethod = false, onAgree, onBack } = props;
  const { busy = false, error } = props;
  const t = useT();
  const textDir = useTextDir();
  const paragraphs = text.body.split(/\n\s*\n/).map((p) => p.trim());
  const errors = {
    notVerified: 'shell.account.consent.notVerified',
    changed: 'shell.account.consent.changed',
    failed: 'shell.account.tryAgain',
  } as const;
  return (
    <AccountFrame
      title={t('shell.account.consent.title')}
      onBack={onBack}
      actionBar={
        <ActionBar
          primary={
            <Button onPress={onAgree} loading={busy}>
              {t('shell.account.consent.agree')}
            </Button>
          }
        />
      }
    >
      {error ? <Banner tone="attention">{t(errors[error])}</Banner> : null}
      <Text variant="body-sm" color="text-muted" {...textDir}>
        {about
          ? t('shell.account.consent.forProfile', { name: about })
          : t('shell.account.consent.forAccount')}
      </Text>
      {text.locales.length > 1 ? (
        <Section title={t('shell.account.consent.language')}>
          <OptionList
            label={t('shell.account.consent.language')}
            options={text.locales.map((id) => ({ id, label: ownName(id) ?? id, lang: id }))}
            selected={text.locale}
            onSelect={onLocale}
            columns={2}
          />
        </Section>
      ) : null}
      <Section title={text.title}>
        <Words>{paragraphs}</Words>
      </Section>
      <Section title={t('shell.account.consent.verify')}>
        {testMethod ? (
          <Banner tone="info" icon="flask-conical">
            {t('shell.account.consent.testMethod')}
          </Banner>
        ) : typeof verification === 'string' ? (
          <Text {...textDir}>{verification}</Text>
        ) : (
          verification
        )}
      </Section>
    </AccountFrame>
  );
}
