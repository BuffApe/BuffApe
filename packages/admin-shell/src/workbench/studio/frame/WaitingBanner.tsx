// The step's agent asked the person a question and is waiting: one calm line above the page, with
// the question quoted and a button to the answer box. Views are props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';

const touch = { minBlockSize: 'var(--target)', minInlineSize: 'var(--target)' };

export function WaitingBanner({
  agent,
  question,
  onAnswer,
}: {
  agent: string;
  question: string;
  onAnswer: () => void;
}) {
  const t = useT();
  return (
    <Banner
      tone="info"
      icon="message-square"
      title={t('studio.frame.waiting.title')}
      style={{ marginBlockEnd: 'var(--space-4)' }}
      action={
        <Button size="sm" variant="secondary" style={touch} onClick={onAnswer}>
          {t('studio.frame.waiting.answer')}
        </Button>
      }
    >
      <span
        data-waiting-question=""
        title={question}
        style={{
          display: '-webkit-box',
          WebkitBoxOrient: 'vertical',
          WebkitLineClamp: 2,
          overflow: 'hidden',
          overflowWrap: 'anywhere',
        }}
      >
        {t('studio.frame.waiting.asks', { agent, question })}
      </span>
    </Banner>
  );
}
