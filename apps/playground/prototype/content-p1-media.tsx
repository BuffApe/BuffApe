// Draft P1: the media library: pictures with their alt text, where each is used, and upload.
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Select } from '../../../packages/admin-shell/src/components/Select.tsx';
import {
  bodyText,
  captionText,
  panelSurface,
} from '../../../packages/admin-shell/src/components/styles.ts';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import { Data, Picture } from './content-p1-blocks.tsx';
import type { MediaRow } from './content-p1-data.ts';
import { useP1T } from './content-p1-words.ts';

const tap = () => {};

export interface MediaTileProps {
  item: MediaRow;
  /** In the picker: smaller, and one is chosen. */
  small?: boolean;
  chosen?: boolean;
}

export function MediaTile({ item, small = false, chosen = false }: MediaTileProps) {
  const t = useP1T();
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
      <Picture small />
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
        {item.file}
      </Data>
      {chosen && (
        <Badge tone="brand" icon="check">
          {t('p1.media.picked')}
        </Badge>
      )}
      {!small &&
        (item.alt ? (
          <Data style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>{item.alt}</Data>
        ) : (
          <span
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 'var(--space-2)',
              alignItems: 'center',
            }}
          >
            <Badge tone="attention" icon="triangle-alert">
              {t('p1.block.noAlt')}
            </Badge>
          </span>
        ))}
      {!small && <span style={captionText}>{t('p1.media.used', { count: item.usedBy })}</span>}
      {!small && !item.alt && (
        <Button variant="secondary" size="sm" onClick={tap}>
          {t('p1.media.addAlt')}
        </Button>
      )}
    </div>
  );
}

export interface ContentP1MediaProps {
  media: readonly MediaRow[];
}

export function ContentP1Media({ media }: ContentP1MediaProps) {
  const t = useP1T();
  return (
    <Page
      audit={false}
      title={t('p1.media.title')}
      sub={t('p1.media.sub')}
      actions={
        <Button icon="upload" onClick={tap}>
          {t('p1.media.upload')}
        </Button>
      }
    >
      <div
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-end' }}
      >
        <div style={{ flex: '1 1 16rem', maxWidth: '28rem' }}>
          <TextField label={t('p1.media.search')} type="search" />
        </div>
        <Select
          label={t('p1.media.filter')}
          value=""
          onChange={tap}
          options={[
            { value: '', label: t('p1.media.all') },
            { value: 'missing', label: t('p1.media.missing') },
          ]}
        />
      </div>
      <section
        aria-label={t('p1.media.grid')}
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 13rem), 1fr))',
        }}
      >
        {media.map((m) => (
          <MediaTile key={m.id} item={m} />
        ))}
      </section>
    </Page>
  );
}
