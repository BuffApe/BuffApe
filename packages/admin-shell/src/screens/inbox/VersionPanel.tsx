// One version in a set: which item it is, its content, and the live version beside it.
// The content is shown by the product's renderer for the kind, or as JSON when it has none; a
// kind with its own comparison (the prototype's screenshots) lays out both versions itself.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import type { ContentKindView } from '../../admin-context.ts';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { JsonView } from '../../components/JsonView.tsx';
import { Panel } from '../../components/Panel.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { shownAs } from '../content/labels.tsx';
import { ItemQaBlock } from '../content/RunLabels.tsx';
import type { ReviewVersion, SetVersion } from './types.ts';

export interface VersionPanelProps {
  version: ReviewVersion;
  /** How the product shows each content kind (`useAdmin().contentKinds`). */
  kinds: Readonly<Record<string, ContentKindView>>;
  /** Offer "Remove": takes this version out of the set. */
  onRemove?: (() => void) | undefined;
  /** Offer "Send back" for this item alone: it regenerates with a note (a generated version). */
  onSendBack?: (() => void) | undefined;
}

/** A column of the side by side: a caption over one version's content. */
function Side({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', minWidth: 0 }}>
      <span style={captionText}>{caption}</span>
      {children}
    </div>
  );
}

export function VersionPanel({ version, kinds, onRemove, onSendBack }: VersionPanelProps) {
  const t = useT();
  const f = useFormat();
  const { row, content, live, state, qa } = version;
  const kind = kinds[row.kind];
  const name = kind ? t(kind.label) : row.kind;
  // With nothing to compare: it is live now, it is the item's first version, or it is just content.
  const alone = row.liveVersionId === row.id ? 'live' : row.state === 'draft' ? 'new' : 'content';
  const show = (value: unknown, shown: NonNullable<ReviewVersion['live']> | SetVersion) => {
    const Render = kind?.Render;
    return Render ? (
      <Render content={value} {...shownAs(row, shown)} />
    ) : (
      <JsonView
        value={value}
        label={t('admin.inbox.version.contentOf', { key: row.key, version: shown.versionNo })}
      />
    );
  };

  return (
    <Panel
      title={`${name} · ${row.key}`}
      action={
        <>
          {onSendBack && (
            <Button
              size="sm"
              variant="ghost"
              icon="undo-2"
              aria-label={t('admin.generation.sendBackItem.label', { key: row.key })}
              onClick={onSendBack}
            >
              {t('admin.inbox.sendBack.action')}
            </Button>
          )}
          {onRemove && (
            <Button
              size="sm"
              variant="ghost"
              icon="x"
              aria-label={t('admin.inbox.remove.label', { key: row.key })}
              onClick={onRemove}
            >
              {t('admin.inbox.remove.action')}
            </Button>
          )}
        </>
      }
    >
      <span
        style={{
          ...captionText,
          display: 'flex',
          gap: 'var(--space-2)',
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        {f.language(row.locale)} · {t('admin.inbox.version.number', { version: row.versionNo })}
        {row.editedByHand && <Badge icon="pencil">{t('admin.inbox.version.byHand')}</Badge>}
      </span>
      {qa && <ItemQaBlock qa={qa} />}
      {state ??
        (kind?.Compare ? (
          <kind.Compare content={content} live={live} {...shownAs(row, row)} />
        ) : live ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(16rem, 1fr))',
              gap: 'var(--space-4)',
            }}
          >
            <Side caption={t('admin.inbox.version.live', { version: live.versionNo })}>
              {show(live.content, live)}
            </Side>
            <Side caption={t('admin.inbox.version.proposed', { version: row.versionNo })}>
              {show(content, row)}
            </Side>
          </div>
        ) : (
          <Side caption={t(`admin.inbox.version.alone.${alone}`)}>{show(content, row)}</Side>
        ))}
    </Panel>
  );
}
