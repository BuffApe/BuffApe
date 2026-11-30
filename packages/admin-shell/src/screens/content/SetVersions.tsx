// The versions in a set: which item each is, its language and number, and what it does to what
// is live. A row opens its item; while the set is drafted, a version can be removed. A view.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { useFormat } from '../../hooks.ts';
import type { SetVersion } from '../inbox/types.ts';
import { type Kinds, useItemName } from './labels.tsx';

export interface SetVersionsProps {
  versions: readonly SetVersion[];
  kinds: Kinds;
  onOpenItem: (itemId: string) => void;
  /** Offer "Remove" on each version (only while the set is drafted). */
  onRemove?: ((version: SetVersion) => void) | undefined;
}

/** What a version in a set does to its item: goes live for the first time, replaces, or is live. */
function effect(v: SetVersion): string {
  if (v.liveVersionId === v.id) return 'live';
  if (v.state === 'draft') return v.liveVersionId ? 'replaces' : 'first';
  return 'gone';
}

export function SetVersions({ versions, kinds, onOpenItem, onRemove }: SetVersionsProps) {
  const t = useT();
  const f = useFormat();
  const itemName = useItemName(kinds);
  const byId = new Map(versions.map((v) => [v.id, v]));
  return (
    <DataList
      label={t('admin.content.set.versionsLabel')}
      cols={[
        { k: t('admin.content.field.item'), w: 'minmax(0,2fr)' },
        { k: t('admin.content.field.language') },
        { k: t('admin.content.field.version'), w: 'minmax(0,1.4fr)' },
        { k: t('admin.content.field.effect'), w: 'minmax(0,1.6fr)' },
        ...(onRemove ? [{ k: t('admin.content.field.actions'), end: true }] : []),
      ]}
      rows={versions.map((v) => ({
        id: v.id,
        cells: [
          { v: itemName(v) },
          { v: f.language(v.locale) },
          {
            v: v.versionNo,
            el: (
              <span
                style={{
                  display: 'flex',
                  gap: 'var(--space-2)',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                {t('admin.content.version.number', { version: v.versionNo })}
                {v.editedByHand && <Badge icon="pencil">{t('admin.content.version.byHand')}</Badge>}
              </span>
            ),
          },
          { v: t(`admin.content.set.effect.${effect(v)}`) },
          ...(onRemove
            ? [
                {
                  el: (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="x"
                      aria-label={t('admin.inbox.remove.label', { key: v.key })}
                      // The row opens the item: a click or Enter here is for the button only.
                      onKeyDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(v);
                      }}
                    >
                      {t('admin.inbox.remove.action')}
                    </Button>
                  ),
                },
              ]
            : []),
        ],
      }))}
      onRow={(r) => {
        const v = byId.get(r.id);
        if (v) onOpenItem(v.itemId);
      }}
    />
  );
}
