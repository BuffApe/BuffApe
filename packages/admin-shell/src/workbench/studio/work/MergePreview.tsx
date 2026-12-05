import type { MergePreview } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { List, Mono } from './parts.tsx';

export function MergePreviewPanel({
  preview,
  onMerge,
  onWithdraw,
  merging,
  stale,
}: {
  preview: MergePreview | null | undefined;
  onMerge?: () => void;
  /** Only while the host has not answered this change's merge request. */
  onWithdraw?: () => void;
  merging: boolean;
  stale: boolean;
}) {
  const t = useT();
  return (
    <>
      <strong>{t('studio.work.merge.title')}</strong>
      {stale && <span role="status">{t('studio.work.merge.stale')}</span>}
      {preview ? (
        <>
          <span>{t('studio.work.merge.files', { count: preview.filesChanged })}</span>
          <span>{t('studio.work.merge.behind', { count: preview.behind })}</span>
          <span>{t(`studio.work.merge.state.${preview.merge}`)}</span>
          {preview.busy && <span>{t('studio.work.merge.busy')}</span>}
          {preview.held && <span>{t('studio.work.merge.held')}</span>}
          {preview.limited && <span>{t('studio.work.merge.tooLarge')}</span>}
          {preview.checks ? (
            <>
              <PreviewChecks stage="before" {...preview.checks.before} />
              <PreviewChecks stage="after" {...preview.checks.after} />
            </>
          ) : (
            <span>{t('studio.work.merge.checksUnknown')}</span>
          )}
          <span>{t('studio.work.merge.snapshot')}</span>
        </>
      ) : (
        <span role="status">
          {t(preview === null ? 'studio.work.merge.unavailable' : 'studio.work.merge.loading')}
        </span>
      )}
      {preview !== undefined && onMerge && (
        <Button
          variant="secondary"
          style={{ minBlockSize: 'var(--target)', minInlineSize: 'var(--target)' }}
          disabled={merging || stale}
          onClick={onMerge}
        >
          {t('studio.work.merge.confirm')}
        </Button>
      )}
      {onWithdraw && (
        <Button
          variant="secondary"
          style={{ minBlockSize: 'var(--target)', minInlineSize: 'var(--target)' }}
          disabled={merging}
          onClick={onWithdraw}
        >
          {t('studio.work.merge.withdraw')}
        </Button>
      )}
    </>
  );
}

function PreviewChecks({
  stage,
  commands,
  more,
}: {
  stage: 'before' | 'after';
  commands: readonly string[];
  more: number;
}) {
  const t = useT();
  if (!commands.length && !more) return null;
  return (
    <>
      <span>{t(`studio.work.merge.${stage}`)}</span>
      <List gap="var(--space-1)">
        {commands.map((command, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: declared commands can repeat and keep their order
          <li key={index}>
            <Mono>{command}</Mono>
          </li>
        ))}
        {more > 0 && <li>{t('studio.work.merge.moreChecks', { count: more })}</li>}
      </List>
    </>
  );
}
