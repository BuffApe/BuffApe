import { useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  Page,
  Text,
  TextField,
  TopBar,
  useTextDir,
} from '@buffcore/ui';
import { View } from 'react-native';

export interface WaitlistLaunchViewProps {
  productName: string;
  email: string;
  onEmail: (value: string) => void;
  onJoin: () => void;
  joining: boolean;
  /** They joined: the link to their place is on its way to their inbox. */
  joined?: boolean;
  /** They came through a friend's referral link. */
  referred?: boolean;
  error?: string;
  /** The honeypot, hidden from people: a bot that fills it is answered and never kept. */
  website: string;
  onWebsite: (value: string) => void;
}

/** The public launch page with the join form, as a view: props in, UI out. */
export function WaitlistLaunchView(props: WaitlistLaunchViewProps) {
  const { productName, email, onEmail, onJoin, joining, joined, referred, error } = props;
  const t = useT();
  const dir = useTextDir();
  return (
    <AppFrame
      topBar={<TopBar title={productName} />}
      actionBar={
        joined ? undefined : (
          <ActionBar
            primary={
              <Button onPress={onJoin} loading={joining} disabled={!email.trim()}>
                {t('waitlist.app.launch.join')}
              </Button>
            }
          />
        )
      }
    >
      <Page width="narrow">
        <Text variant="heading-1" {...dir}>
          {t('waitlist.app.launch.title', { product: productName })}
        </Text>
        <Text variant="body-lg" {...dir}>
          {t('waitlist.app.launch.intro')}
        </Text>
        {referred && !joined ? (
          <Banner tone="info" icon="heart-handshake">
            {t('waitlist.app.launch.referred')}
          </Banner>
        ) : null}
        {error ? <Banner tone="error">{error}</Banner> : null}
        {joined ? (
          <Banner tone="success" icon="circle-check" title={t('waitlist.app.launch.joinedTitle')}>
            {t('waitlist.app.launch.joined')}
          </Banner>
        ) : (
          <TextField
            label={t('waitlist.app.launch.email')}
            type="email"
            value={email}
            onChange={onEmail}
            onSubmit={onJoin}
            help={t('waitlist.app.launch.help')}
          />
        )}
        {/* The honeypot: out of sight and out of the accessibility tree; people never fill it. */}
        <View style={{ display: 'none' }} aria-hidden>
          <TextField
            label={t('waitlist.app.launch.honeypot')}
            value={props.website}
            onChange={props.onWebsite}
          />
        </View>
      </Page>
    </AppFrame>
  );
}
