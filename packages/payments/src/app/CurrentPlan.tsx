import { formatDate } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Button, Chip, Text, useTextDir } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { Plan, Subscription } from '../contract.ts';
import { priceText } from '../price.ts';

export interface CurrentPlanProps {
  subscription: Subscription;
  /** The plan as the product names it; undefined when the product no longer offers it. */
  plan: Plan | undefined;
  onManage: () => void;
  opening: boolean;
}

/** The account's plan, its state and its date, and the way to Stripe's portal. */
export function CurrentPlan({ subscription, plan, onManage, opening }: CurrentPlanProps) {
  const t = useT();
  const { locale } = useLocale();
  const dir = useTextDir();
  const { status, ending, periodEnd } = subscription;
  const chip =
    status === 'past_due' ? (
      <Chip tone="attention" icon="triangle-alert" size="sm">
        {t('payments.app.status.past_due')}
      </Chip>
    ) : ending ? (
      <Chip tone="neutral" icon="clock" size="sm">
        {t('payments.app.status.ending')}
      </Chip>
    ) : (
      <Chip tone="success" icon="circle-check" size="sm">
        {t('payments.app.status.active')}
      </Chip>
    );
  return (
    <View style={styles.panel}>
      <Text variant="label" color="text-muted" {...dir}>
        {t('payments.app.current.title')}
      </Text>
      <View style={styles.name}>
        <Text variant="heading-2" {...dir}>
          {plan?.name ?? subscription.plan}
        </Text>
        {chip}
      </View>
      {plan?.price ? <Text {...dir}>{priceText(t, locale, plan.price)}</Text> : null}
      {periodEnd ? (
        <Text color="text-muted" {...dir}>
          {t(ending ? 'payments.app.ends' : 'payments.app.renews', {
            date: formatDate(locale, periodEnd),
          })}
        </Text>
      ) : null}
      <View style={styles.manage}>
        <Button variant="secondary" icon="external-link" onPress={onManage} loading={opening}>
          {t('payments.app.manage')}
        </Button>
        <Text variant="body-sm" color="text-muted" {...dir}>
          {t('payments.app.manageHelp')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  panel: {
    gap: theme.space['space-2'],
    padding: theme.space['space-4'],
    backgroundColor: theme.color['surface-panel'],
    borderWidth: theme.border['border-width-panel'],
    borderColor: theme.color['border-hairline'],
    borderRadius: theme.radius['radius-panel'],
  },
  name: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.space['space-2'],
  },
  manage: { gap: theme.space['space-2'], paddingTop: theme.space['space-2'] },
}));
