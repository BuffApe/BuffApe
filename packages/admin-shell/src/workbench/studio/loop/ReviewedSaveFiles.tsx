import { useT } from '@buffcore/i18n/react';
import { useId, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { monoText } from '../../../components/styles.ts';
import { savePathLabel } from './save-path-label.ts';
import type { ReviewedSave } from './useReviewedSave.ts';

const code = { ...monoText, overflowWrap: 'anywhere' } as const;
const edge = 'var(--space-5)';

export const fileSummary = { cursor: 'pointer', paddingBlock: 'var(--space-3)' } as const;
/**
 * A sunken, scrolling well. Shades at its edges show while more rows lie beyond them: the
 * `local` covers travel with the rows and hide each shade at the list's own ends.
 */
export const fileList = {
  display: 'grid',
  gap: 'var(--space-3)',
  listStyle: 'none',
  margin: 0,
  padding: 'var(--space-2) var(--space-3)',
  minInlineSize: 0,
  overflowWrap: 'anywhere',
  maxBlockSize: 'calc(var(--space-6) * 12)',
  overflowY: 'auto',
  border: 'var(--border-width-hairline) solid var(--border-hairline)',
  borderRadius: 'var(--radius-control)',
  background: [
    `linear-gradient(var(--surface-sunken) 30%, transparent) top / 100% ${edge} no-repeat local`,
    `linear-gradient(transparent, var(--surface-sunken) 70%) bottom / 100% ${edge} no-repeat local`,
    `linear-gradient(var(--border-default), transparent) top / 100% var(--space-3) no-repeat scroll`,
    `linear-gradient(transparent, var(--border-default)) bottom / 100% var(--space-3) no-repeat scroll`,
    'var(--surface-sunken)',
  ].join(', '),
} as const;

/** Every path in the review card's collapsed, scrolling list; the summary says what they are. */
export function FileNames({ files, summary }: { files: readonly string[]; summary?: string }) {
  const t = useT();
  return (
    <details>
      <summary style={fileSummary}>
        {summary ?? t('studio.save.proposedCount', { count: files.length })}
      </summary>
      <ul aria-label={t('studio.loop.planning.save.files')} style={fileList}>
        {files.map((file) => (
          <li key={file} translate="no" style={{ ...monoText, color: 'var(--text-body)' }}>
            {savePathLabel(file)}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** One native disclosure, with at most 100 rows and every path reachable. */
export function ReviewedSaveFiles({ save }: { save: ReviewedSave }) {
  const t = useT();
  const id = useId();
  const completed = ['saved', 'recovery'].includes(save.phase);
  const files = completed ? save.files : save.candidates;
  const [offset, setOffset] = useState(0);
  const start = Math.min(offset, Math.max(0, Math.ceil(files.length / 100) - 1) * 100);
  const shown = files.slice(start, start + 100);
  const more = files.length - start - shown.length;
  return (
    <details>
      <summary style={fileSummary}>
        {t(completed ? 'studio.save.savedCount' : 'studio.save.proposedCount', {
          count: files.length,
        })}
      </summary>
      <ul aria-label={t('studio.save.title')} style={fileList}>
        {shown.map((file, index) => (
          <FileRow key={file} file={file} id={`${id}-${index}`} save={save} completed={completed} />
        ))}
      </ul>
      {start > 0 && (
        <Button disabled={save.phase === 'saving'} onClick={() => setOffset(start - 100)}>
          {t('studio.save.previous')}
        </Button>
      )}
      {more > 0 && (
        <Button disabled={save.phase === 'saving'} onClick={() => setOffset(start + 100)}>
          {t('studio.save.more', { count: more })}
        </Button>
      )}
    </details>
  );
}

function FileRow({
  file,
  id,
  save,
  completed,
}: {
  file: string;
  id: string;
  save: ReviewedSave;
  completed: boolean;
}) {
  const t = useT();
  if (completed)
    return (
      <li>
        <code translate="no" style={code}>
          {savePathLabel(file)}
        </code>
      </li>
    );
  return (
    <li>
      <label
        htmlFor={id}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          minBlockSize: 'var(--control-lg)',
          paddingBlock: 'var(--space-2)',
        }}
      >
        <input
          id={id}
          type="checkbox"
          checked={save.files.includes(file)}
          disabled={save.phase === 'saving'}
          onChange={() => save.toggle(file)}
        />
        <code translate="no" style={code}>
          {savePathLabel(file)}
        </code>
        {save.kinds?.[file] && <span>{t(`studio.save.${save.kinds[file]}`)}</span>}
        {save.earlierSnapshots?.includes(file) && <span>{t('studio.save.earlierSnapshot')}</span>}
      </label>
    </li>
  );
}
