// The media library, moved from draft P1: pictures with their alt text and where each is used,
// search, the missing-alt filter and upload. A view: props in, UI out (`MediaScreen` wires it).
import { Badge, Button, Page, Select, TextField } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { bodyText, captionText, Data, MediumPicture, panelSurface } from '../parts.tsx';
import type { MediaRow } from './contract.ts';

/** A file's name as the library knows it: its title, else its upload ID. */
export const nameOf = (m: MediaRow) => m.title ?? m.uploadId.slice(0, 8);

export interface MediaTileProps {
  item: MediaRow;
  /** In the picker: smaller, and one is chosen. */
  small?: boolean;
  chosen?: boolean;
  onOpen?: () => void;
}

export function MediaTile({ item, small = false, chosen = false, onOpen }: MediaTileProps) {
  const t = useT();
  const missing = !item.alt && !item.decorative;
  return (
    <div
      style={{
        ...panelSurface,
        display: 'grid',
        gap: 'var(--space-2)',
        padding: 'var(--space-2)',
        alignContent: 'start',
        minWidth: 0,
        outline: chosen ? 'var(--focus-ring-width) solid var(--focus-ring)' : undefined,
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-pressed={small ? chosen : undefined}
        style={{ all: 'unset', cursor: 'pointer', display: 'grid', gap: 'var(--space-2)' }}
      >
        <MediumPicture uploadId={item.status === 'ready' ? item.uploadId : undefined} small />
        <Data
          style={{
            ...bodyText,
            color: 'var(--text-strong)',
            fontWeight: 'var(--weight-medium)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {nameOf(item)}
        </Data>
      </button>
      {chosen && (
        <Badge tone="brand" icon="check">
          {t('publish.admin.media.picked')}
        </Badge>
      )}
      {!small &&
        (missing ? (
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <Badge tone="attention" icon="triangle-alert">
              {t('publish.admin.block.noAlt')}
            </Badge>
          </span>
        ) : (
          item.alt && (
            <Data style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>{item.alt}</Data>
          )
        ))}
      {!small && (
        <span style={captionText}>
          {t('publish.admin.media.used', { count: item.usedBy.count })}
        </span>
      )}
      {!small && missing && (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          {t('publish.admin.media.addAlt')}
        </Button>
      )}
    </div>
  );
}

/** What the library's search and filter leave. */
export function shown(media: readonly MediaRow[], search: string, missingOnly: boolean) {
  const words = search.trim().toLocaleLowerCase();
  return media.filter(
    (m) =>
      (!missingOnly || (!m.alt && !m.decorative)) &&
      (!words || `${m.title ?? ''} ${m.alt}`.toLocaleLowerCase().includes(words)),
  );
}

export interface MediaViewProps {
  media: readonly MediaRow[];
  search: string;
  onSearch: (search: string) => void;
  missingOnly: boolean;
  onMissingOnly: (on: boolean) => void;
  onUpload: () => void;
  uploading?: boolean;
  onOpen: (uploadId: string) => void;
  /** Loading, an error or a notice, above the grid. */
  state?: ReactNode;
  sheet?: ReactNode;
}

export function MediaView(props: MediaViewProps) {
  const t = useT();
  const items = shown(props.media, props.search, props.missingOnly);
  return (
    <Page
      audit={false}
      title={t('publish.admin.media.title')}
      sub={t('publish.admin.media.sub')}
      actions={
        <Button icon="upload" loading={props.uploading} onClick={props.onUpload}>
          {t('publish.admin.media.upload')}
        </Button>
      }
    >
      <div
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-end' }}
      >
        <div style={{ flex: '1 1 16rem', maxWidth: '28rem' }}>
          <TextField
            label={t('publish.admin.media.search')}
            type="search"
            value={props.search}
            onChange={props.onSearch}
          />
        </div>
        <Select
          label={t('publish.admin.media.filter')}
          value={props.missingOnly ? 'missing' : ''}
          onChange={(v) => props.onMissingOnly(v === 'missing')}
          options={[
            { value: '', label: t('publish.admin.media.all') },
            { value: 'missing', label: t('publish.admin.media.missing') },
          ]}
        />
      </div>
      {props.state}
      {!props.state && !props.media.length && (
        <p style={{ ...bodyText, margin: 0 }}>{t('publish.admin.media.empty')}</p>
      )}
      <section
        aria-label={t('publish.admin.media.grid')}
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 13rem), 1fr))',
        }}
      >
        {items.map((m) => (
          <MediaTile key={m.uploadId} item={m} onOpen={() => props.onOpen(m.uploadId)} />
        ))}
      </section>
      {props.sheet}
    </Page>
  );
}
