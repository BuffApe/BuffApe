import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';
import { ReviewedSaveView } from './ReviewedSave.tsx';
import { FileNames } from './ReviewedSaveFiles.tsx';
import type { RecordResult } from './usePrototypeRecord.ts';

export function RecordFeedback({ result }: { result?: RecordResult }) {
  const t = useT();
  if (!result) return null;
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-1)',
        minInlineSize: 0,
        overflowWrap: 'anywhere',
      }}
    >
      {result.review && <ReviewedSaveView save={result.review} />}
      {result.snapshot && (
        <>
          <p role="status">{t('studio.save.snapshotNote')}</p>
          <Button
            size="lg"
            style={{
              whiteSpace: 'normal',
              height: 'auto',
              minBlockSize: 'var(--control-lg)',
              maxInlineSize: '100%',
            }}
            onClick={result.snapshot}
          >
            {t('studio.save.snapshot')}
          </Button>
        </>
      )}
      {result.preview && (
        <span style={captionText}>
          {t('studio.loop.design.save.first', { count: result.files?.length ?? 0 })}
        </span>
      )}
      {result.commit && (
        <span style={captionText}>
          {t('studio.loop.planning.save.saved', {
            count: result.files?.length ?? 0,
            commit: result.commit,
          })}
        </span>
      )}
      {!!result.files?.length && (
        <FileNames
          files={result.files}
          summary={
            result.commit
              ? t('studio.save.savedCount', { count: result.files.length })
              : t('studio.save.proposedCount', { count: result.files.length })
          }
        />
      )}
      {!!result.other?.length && (
        <FileNames
          files={result.other}
          summary={t('studio.loop.proto.save.other', { count: result.other.length })}
        />
      )}
      {result.output && (
        <span role="status" style={{ ...captionText, whiteSpace: 'pre-wrap' }}>
          {result.output}
        </span>
      )}
    </div>
  );
}
