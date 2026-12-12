// Over the media library and the editor, moved from draft P1: choosing an image for an image block
// with its alt text, and one medium's alt text, where it is used, and removing it.
import { Banner, Button, Sheet, TextField } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { bodyText, Data, MARK, WithData } from '../parts.tsx';
import type { MediaRow } from './contract.ts';
import { MediaTile, nameOf, shown } from './MediaView.tsx';

export function MediaPicker(props: {
  media: readonly MediaRow[];
  /** The image block's current picture, if any. */
  current?: string | undefined;
  onUse: (uploadId: string, alt: string) => void;
  onUpload: () => void;
  uploading?: boolean;
  /** Why the last upload failed, shown over the library. */
  failed?: string | null;
  onClose: () => void;
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState(props.current);
  const item = props.media.find((m) => m.uploadId === chosen);
  const [alt, setAlt] = useState<string>();
  return (
    <Sheet
      title={t('publish.admin.media.pickTitle')}
      onClose={props.onClose}
      footer={
        <>
          <Button
            variant="secondary"
            icon="upload"
            loading={props.uploading}
            onClick={props.onUpload}
            style={{ marginInlineEnd: 'auto' }}
          >
            {t('publish.admin.media.upload')}
          </Button>
          <Button variant="secondary" onClick={props.onClose}>
            {t('publish.admin.schedule.cancel')}
          </Button>
          <Button
            disabled={!item}
            onClick={() => item && props.onUse(item.uploadId, alt ?? item.alt)}
          >
            {t('publish.admin.media.use')}
          </Button>
        </>
      }
    >
      {props.failed && (
        <Banner tone="error">
          {t('publish.admin.media.uploadFailed', { reason: props.failed })}
        </Banner>
      )}
      <TextField
        label={t('publish.admin.media.search')}
        type="search"
        value={search}
        onChange={setSearch}
      />
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 8rem), 1fr))',
        }}
      >
        {shown(props.media, search, false).map((m) => (
          <MediaTile
            key={m.uploadId}
            item={m}
            small
            chosen={m.uploadId === chosen}
            onOpen={() => {
              setChosen(m.uploadId);
              setAlt(undefined);
            }}
          />
        ))}
      </div>
      <TextField
        label={t('publish.admin.media.alt')}
        value={alt ?? item?.alt ?? ''}
        onChange={setAlt}
        help={t('publish.admin.media.altHelp')}
        disabled={!item}
      />
    </Sheet>
  );
}

export function MediumSheet(props: {
  item: MediaRow;
  onSave: (alt: string) => void;
  onRemove: () => void;
  /** Why removing was refused: the pages using it. */
  inUse?: readonly string[] | undefined;
  busy?: boolean;
  canRemove: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [alt, setAlt] = useState(props.item.alt);
  return (
    <Sheet
      title={nameOf(props.item)}
      sub={
        <span style={bodyText}>
          {t('publish.admin.media.used', { count: props.item.usedBy.count })}
          {props.item.usedBy.records.map((r) => (
            <span key={r.itemId}>
              {' · '}
              <Data>{r.path}</Data>
            </span>
          ))}
        </span>
      }
      onClose={props.onClose}
      footer={
        <>
          {props.canRemove && (
            <Button
              variant="ghost"
              icon="x"
              onClick={props.onRemove}
              style={{ marginInlineEnd: 'auto' }}
            >
              {t('publish.admin.media.remove')}
            </Button>
          )}
          <Button variant="secondary" onClick={props.onClose}>
            {t('publish.admin.schedule.cancel')}
          </Button>
          <Button loading={props.busy} onClick={() => props.onSave(alt)}>
            {t('publish.admin.media.save')}
          </Button>
        </>
      }
    >
      <TextField
        label={t('publish.admin.media.alt')}
        value={alt}
        onChange={setAlt}
        help={t('publish.admin.media.altHelp')}
      />
      {props.inUse && (
        <p role="alert" style={{ ...bodyText, margin: 0, color: 'var(--error-ink)' }}>
          <WithData
            text={t('publish.admin.media.inUse', { pages: MARK })}
            values={[props.inUse.join(', ')]}
          />
        </p>
      )}
    </Sheet>
  );
}
