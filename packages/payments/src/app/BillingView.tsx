import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  Chip,
  IconButton,
  OptionList,
  Page,
  SettingRow,
  Text,
  TopBar,
  useTextDir,
} from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { Billing, Plan } from '../contract.ts';
import { priceText } from '../price.ts';
import { CurrentPlan } from './CurrentPlan.tsx';
import { FailedPaymentNotice } from './FailedPaymentNotice.tsx';

export interface BillingViewProps {
  billing: Billing;
  /** The plan picked to subscribe to. */
  selected?: string;
  onSelect: (plan: string) => void;
  /** To Stripe Checkout for a plan: a subscription, or a one-off purchase. */
  onCheckout: (plan: string) => void;
  /** To Stripe's customer portal. */
  onManage: () => void;
  /** Opening a Stripe page: the plan's key, or `portal`. */
  opening?: string;
  /** Back from Checkout, before Stripe's report has arrived. */
  confirming?: boolean;
  error?: string;
  onBack: () => void;
}

/** "Plan and billing", as a view: choose a plan, manage it, a failed payment, one-off purchases. */
export function BillingView(props: BillingViewProps) {
  const { billing, selected, opening, onCheckout } = props;
  const { mode, plans, subscription, failed, paid } = billing;
  const t = useT();
  const { locale } = useLocale();
  const dir = useTextDir();
  const on = mode === 'test' || mode === 'live';
  const priced = on
    ? plans.filter((p): p is Plan & { price: NonNullable<Plan['price']> } => !!p.price)
    : [];
  const recurring = priced.filter((p) => p.price.interval);
  const oneOff = priced.filter((p) => !p.price.interval);
  const subscribed = subscription && subscription.status !== 'canceled' ? subscription : null;
  // Back from Checkout, the plans wait for Stripe's report: a second Checkout would pay twice.
  const choosing = !subscribed && !props.confirming && recurring.length > 0;
  return (
    <AppFrame
      topBar={
        <TopBar
          leading={
            <IconButton icon="arrow-left" label={t('payments.app.back')} onPress={props.onBack} />
          }
          title={t('payments.app.title')}
        />
      }
      actionBar={
        choosing ? (
          <ActionBar
            primary={
              <Button
                onPress={() => selected && onCheckout(selected)}
                disabled={!selected}
                loading={Boolean(selected) && opening === selected}
              >
                {t('payments.app.choose.continue')}
              </Button>
            }
          />
        ) : undefined
      }
    >
      <Page width="narrow">
        {props.error ? <Banner tone="error">{props.error}</Banner> : null}
        {mode === 'test' ? (
          <Banner tone="info" icon="flask-conical" title={t('payments.app.testMode')}>
            {t('payments.app.testModeHelp')}
          </Banner>
        ) : null}
        {!on ? (
          <Banner tone="info" icon="info">
            {t('payments.app.off')}
          </Banner>
        ) : null}
        {props.confirming ? (
          <Banner tone="info" icon="loader-circle">
            {t('payments.app.confirming')}
          </Banner>
        ) : null}
        {failed ? (
          <FailedPaymentNotice
            failed={failed}
            onUpdate={props.onManage}
            updating={opening === 'portal'}
          />
        ) : null}
        {subscribed ? (
          <CurrentPlan
            subscription={subscribed}
            plan={plans.find((p) => p.key === subscribed.plan)}
            onManage={props.onManage}
            opening={opening === 'portal'}
          />
        ) : null}
        {choosing ? (
          <View style={styles.choose}>
            <Text variant="heading-3" {...dir}>
              {t('payments.app.choose.title')}
            </Text>
            <OptionList
              label={t('payments.app.choose.title')}
              options={recurring.map((p) => ({
                id: p.key,
                label: p.name,
                sub: [priceText(t, locale, p.price), p.description].filter(Boolean).join(' · '),
              }))}
              selected={selected}
              onSelect={props.onSelect}
            />
            <Text variant="body-sm" color="text-muted" {...dir}>
              {t('payments.app.choose.secure')}
            </Text>
          </View>
        ) : null}
        {oneOff.length > 0 ? (
          <View>
            <Text variant="heading-3" {...dir}>
              {t('payments.app.oneOff.title')}
            </Text>
            {oneOff.map((p, i) => (
              <SettingRow
                key={p.key}
                first={i === 0}
                label={p.name}
                help={[priceText(t, locale, p.price), p.description].filter(Boolean).join(' · ')}
              >
                {paid.includes(p.key) ? (
                  <Chip tone="success" icon="circle-check" size="sm">
                    {t('payments.app.oneOff.paid')}
                  </Chip>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => onCheckout(p.key)}
                    loading={opening === p.key}
                  >
                    {t('payments.app.oneOff.buy')}
                  </Button>
                )}
              </SettingRow>
            ))}
          </View>
        ) : null}
      </Page>
    </AppFrame>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  choose: { gap: theme.space['space-3'] },
}));
