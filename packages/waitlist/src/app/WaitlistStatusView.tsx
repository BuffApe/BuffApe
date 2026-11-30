import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { ActionBar, AppFrame, Banner, Button, Page, Text, TopBar, useTextDir } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

export interface WaitlistStatusViewProps {
  productName: string;
  /** Their place among those waiting (1 is next); null once invited. */
  place: number | null;
  /** Everyone waiting, them included. */
  waiting: number;
  referrals: number;
  /** The link they share: the launch page with their code. */
  referralLink: string;
  invited: boolean;
  onCopy: () => void;
  /** The link was just copied. */
  copied?: boolean;
  onLeave: () => void;
  leaving?: boolean;
  /** They left: their entry is deleted. */
  left?: boolean;
  error?: string;
}

/** "You're on the list": their place, their referral link and what it does, as a view. */
export function WaitlistStatusView(props: WaitlistStatusViewProps) {
  const { productName, place, waiting, referrals, referralLink, invited } = props;
  const t = useT();
  const dir = useTextDir();
  if (props.left)
    return (
      <AppFrame topBar={<TopBar title={productName} />}>
        <Page width="narrow">
          <Banner tone="success" icon="circle-check">
            {t('waitlist.app.status.left')}
          </Banner>
        </Page>
      </AppFrame>
    );
  return (
    <AppFrame
      topBar={<TopBar title={productName} />}
      actionBar={
        <ActionBar
          secondary={
            <Button variant="ghost" onPress={props.onLeave} loading={Boolean(props.leaving)}>
              {t('waitlist.app.status.leave')}
            </Button>
          }
          primary={
            invited ? undefined : (
              <Button onPress={props.onCopy} icon={props.copied ? 'circle-check' : undefined}>
                {t(props.copied ? 'waitlist.app.status.copied' : 'waitlist.app.status.copy')}
              </Button>
            )
          }
        />
      }
    >
      <Page width="narrow">
        {props.error ? <Banner tone="error">{props.error}</Banner> : null}
        {invited || place === null ? (
          <Banner tone="success" icon="circle-check" title={t('waitlist.app.status.invitedTitle')}>
            {t('waitlist.app.status.invited', { product: productName })}
          </Banner>
        ) : (
          <>
            <Text variant="heading-1" {...dir}>
              {t('waitlist.app.status.title')}
            </Text>
            <View style={styles.place}>
              <Text variant="display" {...dir}>
                {t('waitlist.app.status.place', { place })}
              </Text>
              <Text color="text-muted" {...dir}>
                {t('waitlist.app.status.waiting', { waiting })}
              </Text>
            </View>
            <Text {...dir}>{t('waitlist.app.status.referrals', { count: referrals })}</Text>
            <View style={styles.panel}>
              <Text variant="label" {...dir}>
                {t('waitlist.app.status.linkLabel')}
              </Text>
              <Text selectable>{referralLink}</Text>
              <Text variant="body-sm" color="text-muted" {...dir}>
                {t('waitlist.app.status.rule')}
              </Text>
            </View>
          </>
        )}
      </Page>
    </AppFrame>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  place: { gap: theme.space['space-1'] },
  panel: {
    gap: theme.space['space-2'],
    padding: theme.space['space-4'],
    backgroundColor: theme.color['surface-panel'],
    borderWidth: theme.border['border-width-panel'],
    borderColor: theme.color['border-hairline'],
    borderRadius: theme.radius['radius-panel'],
  },
}));
