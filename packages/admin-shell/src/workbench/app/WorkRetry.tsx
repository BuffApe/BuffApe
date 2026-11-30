import { useT } from '@buffcore/i18n/react';
import { useRef, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Row } from '../studio/work/parts.tsx';

/** A stopped turn's Retry: the same send as the panel's, once at a time. */
export function WorkRetry({ onRetry }: { onRetry: () => Promise<unknown> | undefined }) {
  const t = useT();
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const retry = async () => {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    try {
      await onRetry();
    } finally {
      locked.current = false;
      setPending(false);
    }
  };
  return (
    <Row style={{ paddingInline: 'var(--space-3)', paddingBlockEnd: 'var(--space-2)' }}>
      <Button
        size="sm"
        variant="secondary"
        style={{ minBlockSize: 'var(--target)', minInlineSize: 'var(--target)' }}
        loading={pending}
        onClick={() => void retry()}
      >
        {t('studio.work.retry')}
      </Button>
    </Row>
  );
}
