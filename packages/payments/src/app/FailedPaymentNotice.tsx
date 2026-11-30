import { formatDate, formatMoney } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Banner, Button } from '@buffcore/ui';
import type { Payment } from '../contract.ts';

export interface FailedPaymentNoticeProps {
  failed: Payment;
  /** To Stripe's portal, to change the card. */
  onUpdate: () => void;
  updating?: boolean;
}

/** A payment that failed: what and when, and the way to pay it. A product may show it anywhere. */
export function FailedPaymentNotice({ failed, onUpdate, updating }: FailedPaymentNoticeProps) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <Banner
      tone="error"
      icon="credit-card"
      title={t('payments.app.failed.title')}
      action={
        <Button size="sm" variant="secondary" onPress={onUpdate} loading={Boolean(updating)}>
          {t('payments.app.failed.update')}
        </Button>
      }
    >
      {t('payments.app.failed.body', {
        amount: formatMoney(locale, failed.amount, failed.currency),
        date: formatDate(locale, failed.at),
      })}
    </Banner>
  );
}
