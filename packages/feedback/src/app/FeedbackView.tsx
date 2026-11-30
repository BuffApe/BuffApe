import { useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  Text,
  TextField,
  TopBar,
  useTextDir,
} from '@buffcore/ui';

export interface FeedbackViewProps {
  draft: string;
  onDraft: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  /** The last feedback reached the team. */
  sent?: boolean;
  error?: string;
  onBack: () => void;
}

/** "Send feedback", as a view: props in, UI out (FeedbackScreen wires it). */
export function FeedbackView(props: FeedbackViewProps) {
  const { draft, onDraft, onSend, sending, sent, error, onBack } = props;
  const t = useT();
  const dir = useTextDir();
  return (
    <AppFrame
      topBar={
        <TopBar
          leading={<IconButton icon="arrow-left" label={t('feedback.app.back')} onPress={onBack} />}
          title={t('feedback.app.title')}
        />
      }
      actionBar={
        <ActionBar
          primary={
            <Button onPress={onSend} loading={sending} disabled={!draft.trim()}>
              {t('feedback.app.send')}
            </Button>
          }
        />
      }
    >
      <Page>
        {error ? <Banner tone="error">{error}</Banner> : null}
        {sent ? (
          <Banner tone="success" icon="circle-check">
            {t('feedback.app.sent')}
          </Banner>
        ) : null}
        <Text {...dir}>{t('feedback.app.intro')}</Text>
        <TextField
          label={t('feedback.app.label')}
          value={draft}
          onChange={onDraft}
          multiline
          rows={5}
          help={t('feedback.app.help')}
        />
      </Page>
    </AppFrame>
  );
}
