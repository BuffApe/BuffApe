// Files as a quiet second option under the idea: one small button that opens "Files" / "A folder",
// a drop target only while files are dragged over the page, and, once files are in, their list
// with the budget they take (neutral, no accent) and a way to remove each. On a phone the list
// folds to one line, so "Start the brief" stays in view.
import { SOURCES_MAX_BYTES, SOURCES_MAX_FILES } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Badge } from '../../../../components/Badge.tsx';
import { Button } from '../../../../components/Button.tsx';
import { Icon } from '../../../../components/Icon.tsx';
import { IconButton } from '../../../../components/IconButton.tsx';
import { Meter } from '../../../../components/Meter.tsx';
import { bodyText, captionText } from '../../../../components/styles.ts';
import { PHONE_BELOW, useNarrow } from '../../../../use-narrow.ts';
import { Path } from '../parts.tsx';
import { fileRows, type StartFileRow, type StartFilesView, totalBytes } from './types.ts';

const quiet = { ...captionText, fontWeight: 'var(--weight-regular)' };

/** Sizes as people read them: KB under a megabyte, MB with one decimal above. */
export function useSize() {
  const t = useT();
  return (bytes: number) =>
    bytes < 1024 * 1024
      ? t('studio.files.kb', { size: Math.max(1, Math.round(bytes / 1024)) })
      : t('studio.files.mb', { size: Math.round((bytes / 1024 / 1024) * 10) / 10 });
}

/** The one quiet way in: a small button whose menu picks files or a folder. */
export function AttachFiles({
  onPick,
  label,
}: {
  onPick?: (folder: boolean) => void;
  label: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const choose = (folder: boolean) => {
    setOpen(false);
    onPick?.(folder);
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)', alignItems: 'center' }}>
      <Button
        size="sm"
        variant="ghost"
        icon="upload"
        aria-expanded={open}
        disabled={!onPick}
        onClick={() => setOpen(!open)}
        style={{ marginInlineStart: 'calc(-1 * var(--space-2))' }}
      >
        {label}
      </Button>
      {open && (
        // biome-ignore lint/a11y/useSemanticElements: a group of two buttons, not a form fieldset
        <span
          role="group"
          aria-label={t('studio.files.menu')}
          style={{ display: 'flex', gap: 'var(--space-1)' }}
        >
          <Button size="sm" variant="secondary" icon="file-text" onClick={() => choose(false)}>
            {t('studio.files.menu.files')}
          </Button>
          <Button size="sm" variant="secondary" icon="folder" onClick={() => choose(true)}>
            {t('studio.files.menu.folder')}
          </Button>
        </span>
      )}
    </div>
  );
}

/** Shown over the page only while files are dragged over it. */
export function DropTarget() {
  const t = useT();
  return (
    <div
      aria-hidden
      style={{
        position: 'fixed',
        inset: 'var(--space-4)',
        zIndex: 10,
        display: 'grid',
        alignContent: 'center',
        justifyItems: 'center',
        textAlign: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-4)',
        borderRadius: 'var(--radius-panel)',
        border: 'var(--border-width-selected) dashed var(--brand-border)',
        background: 'var(--brand-tint)',
        color: 'var(--brand-ink)',
        pointerEvents: 'none',
      }}
    >
      <Icon name="inbox" size="var(--space-8)" />
      <strong style={{ ...bodyText, color: 'var(--brand-ink)' }}>
        {t('studio.files.drop.over')}
      </strong>
      <span style={{ ...quiet, color: 'var(--brand-ink)' }}>{t('studio.files.drop.kinds')}</span>
    </div>
  );
}

function Row({ row, onRemove }: { row: StartFileRow; onRemove?: (path: string) => void }) {
  const t = useT();
  const size = useSize();
  const detail = row.folder
    ? t('studio.files.folder', { count: row.folder, size: size(row.bytes) })
    : size(row.bytes);
  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        minWidth: 0,
        padding: 'var(--space-1) 0',
        borderBottom: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <Icon name={row.folder ? 'folder' : 'file-text'} style={{ color: 'var(--text-muted)' }} />
      <span style={{ flex: 1, minWidth: 0, display: 'grid' }}>
        <span
          translate="no"
          style={{ ...bodyText, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}
        >
          {row.name}
        </span>
        <span style={quiet}>{detail}</span>
      </span>
      {row.unread && <Badge tone="info">{t('studio.files.unread')}</Badge>}
      <IconButton
        icon="x"
        size="md"
        label={t('studio.files.remove', { name: row.name })}
        disabled={!onRemove}
        onClick={() => onRemove?.(row.name)}
      />
    </li>
  );
}

/** The files once some are in: the list, the budget they take, where they go, and Add more. */
export function FileList({ view }: { view: StartFilesView }) {
  const t = useT();
  const size = useSize();
  const phone = useNarrow(PHONE_BELOW);
  const [shown, setShown] = useState(false);
  const rows = fileRows(view.files);
  const bytes = totalBytes(view.files);
  const used = size(bytes);
  const max = size(SOURCES_MAX_BYTES);
  const files = t('studio.files.count', { count: view.files.length });
  const folded = phone && !shown;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-3)', minWidth: 0 }}>
      {phone && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-2)',
          }}
        >
          <span style={{ ...bodyText, color: 'var(--text-strong)' }}>
            {t('studio.files.summary', { files, used, max })}
          </span>
          <Button size="sm" variant="ghost" aria-expanded={shown} onClick={() => setShown(!shown)}>
            {t(shown ? 'studio.files.hide' : 'studio.files.show')}
          </Button>
        </div>
      )}
      {!folded && (
        <ul
          aria-label={t('studio.files.list')}
          style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}
        >
          {rows.map((row) => (
            <Row key={row.name} row={row} onRemove={view.onRemove} />
          ))}
        </ul>
      )}
      {!folded && rows.some((row) => row.unread) && (
        <span style={quiet}>{t('studio.files.unreadHelp')}</span>
      )}
      {!phone && (
        <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
          <Meter
            tone="neutral"
            value={bytes}
            max={SOURCES_MAX_BYTES}
            label={t('studio.files.budgetLabel', { used, max })}
          />
          <span style={quiet}>
            {t('studio.files.budget', {
              used,
              max,
              count: view.files.length,
              limit: SOURCES_MAX_FILES,
            })}
          </span>
        </div>
      )}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-2)',
        }}
      >
        <span style={quiet}>
          {view.busy ? t('studio.files.adding') : t('studio.files.drop.where')}{' '}
          {!view.busy && <Path>plan/sources/</Path>}
        </span>
        <AttachFiles onPick={view.onPick} label={t('studio.files.drop.more')} />
      </div>
    </div>
  );
}
