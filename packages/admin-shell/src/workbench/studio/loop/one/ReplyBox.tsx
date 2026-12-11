// The reply box inside the card: what the person writes goes to the step's chat, never elsewhere.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../../components/Button.tsx';
import { TextArea } from '../../../../components/TextArea.tsx';
import { CardActions, tall } from './TurnCard.tsx';

export function ReplyBox({
  agent,
  start = '',
  label,
  send,
  help,
  onSend,
  onCancel,
  resend,
}: {
  agent: string;
  /** The words already in the box (a choice named for Change). */
  start?: string;
  label: string;
  send: string;
  /** What happens to the words; by default, they go to the step's chat. */
  help?: string;
  onSend?: (text: string) => void;
  onCancel: () => void;
  /** The words came back after a send that did not go: they can go again unchanged. */
  resend?: boolean;
}) {
  const t = useT();
  const [text, setText] = useState(start);
  const words = text.trim();
  return (
    <>
      <TextArea
        label={label}
        help={help ?? t('studio.one.reply.help', { agent })}
        value={text}
        onChange={setText}
        rows={3}
        autoFocus
      />
      <CardActions>
        <Button
          size="lg"
          icon="send"
          style={tall}
          disabled={!onSend || !words || (!resend && words === start.trim())}
          onClick={() => onSend?.(words)}
        >
          {send}
        </Button>
        <Button size="lg" variant="ghost" style={tall} onClick={onCancel}>
          {t('admin.common.cancel')}
        </Button>
      </CardActions>
    </>
  );
}
