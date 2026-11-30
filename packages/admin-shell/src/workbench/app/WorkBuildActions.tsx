import { useT } from '@buffcore/i18n/react';
import { useRef, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { captionText } from '../../components/styles.ts';
import { Row } from '../studio/work/parts.tsx';
import type { SaveResult } from './actions.ts';

const touch = { minBlockSize: 'var(--target)', minInlineSize: 'var(--target)' };

export function WorkBuildActions({
  onBuild,
  onMark,
}: {
  onBuild: () => void;
  onMark?: () => Promise<SaveResult>;
}) {
  const t = useT();
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const mark = async () => {
    if (!onMark || locked.current) return;
    locked.current = true;
    setPending(true);
    setError(undefined);
    try {
      const result = await onMark();
      if (!result.ok) setError(result.detail ?? t('studio.work.markBuiltFailed'));
    } catch {
      setError(t('studio.work.markBuiltFailed'));
    } finally {
      locked.current = false;
      setPending(false);
    }
  };
  return (
    <Row style={{ paddingInline: 'var(--space-3)', paddingBlockEnd: 'var(--space-2)' }}>
      <Button size="sm" variant="secondary" style={touch} onClick={onBuild}>
        {t('studio.frame.page.build')}
      </Button>
      {onMark && (
        <Button
          size="sm"
          variant="secondary"
          style={touch}
          loading={pending}
          onClick={() => void mark()}
        >
          {t('studio.work.markBuilt')}
        </Button>
      )}
      {error && (
        <span role="status" style={captionText}>
          {error}
        </span>
      )}
    </Row>
  );
}
