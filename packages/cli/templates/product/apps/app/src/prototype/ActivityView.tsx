import { useLocale, useT } from '@buffcore/i18n/react';
import { AppFrame, Button, Page, Text, TopBar } from '@buffcore/ui';
import type { activityData } from '../../../../prototype/view-data.ts';

type ActivityViewProps = ReturnType<typeof activityData> & {
  onSend: () => void;
  onCredit: () => void;
  onBack: () => void;
};

export function ActivityView({
  people,
  messages,
  entries,
  balanceCents,
  creditCents,
  onSend,
  onCredit,
  onBack,
}: ActivityViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const count = new Intl.NumberFormat(locale);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' });
  const amount = (cents: number) => money.format(cents / 100);

  return (
    <AppFrame topBar={<TopBar width="reading" title={t('prototype.activity.title')} />}>
      <Page gap="space-3">
        <Text variant="heading-1">
          {t('prototype.activity.people', { count: count.format(people.length) })}
        </Text>
        {people.map(({ id, name, optedOut }) => (
          <Text key={id}>
            {optedOut
              ? t('prototype.activity.optedOut', { name })
              : t('prototype.activity.optedIn', { name })}
          </Text>
        ))}
        <Button onPress={onSend}>{t('prototype.activity.send')}</Button>
        <Text variant="heading-2">
          {t('prototype.activity.messages', { count: count.format(messages.length) })}
        </Text>
        {messages.map(({ id, name }) => (
          <Text key={id}>{t('prototype.activity.recipient', { name })}</Text>
        ))}
        <Text variant="heading-2">
          {t('prototype.activity.balance', { amount: amount(balanceCents) })}
        </Text>
        {entries.map(({ id, amountCents }) => (
          <Text key={id}>{t('prototype.activity.entry', { amount: amount(amountCents) })}</Text>
        ))}
        <Button onPress={onCredit}>
          {t('prototype.activity.credit', { amount: amount(creditCents) })}
        </Button>
        <Button variant="ghost" onPress={onBack}>
          {t('prototype.activity.back')}
        </Button>
      </Page>
    </AppFrame>
  );
}
