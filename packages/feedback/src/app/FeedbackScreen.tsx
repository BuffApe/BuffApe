import { errorText, useShell } from '@buffcore/app-shell';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { router } from 'expo-router';
import { useState } from 'react';
import { sendFeedback } from '../contract.ts';
import { FeedbackView } from './FeedbackView.tsx';

/**
 * "Send feedback", wired: the product shows it with a one-line route,
 * `export { FeedbackScreen as default } from '@buffcore/feedback/app';`.
 */
export function FeedbackScreen() {
  const t = useT();
  const { api } = useShell();
  const send = useAction(api, sendFeedback, []);
  const [draft, setDraft] = useState('');
  return (
    <FeedbackView
      draft={draft}
      onDraft={setDraft}
      onSend={() => send.mutate({ body: { text: draft } }, { onSuccess: () => setDraft('') })}
      sending={send.isPending}
      sent={send.isSuccess && !draft}
      {...(send.error ? { error: errorText(send.error, t) } : {})}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
