// What approving a set and sending one item back ask before they are sent: exactly what changes
// and how to undo it. `useSetActions` adds the writes; the prototype's scenes show the same words.
// Approving a set with flagged items says so, item by item: the choice is recorded with the set.
import type { ContentSetDetail } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ContentKindView } from '../../admin-context.ts';
import { useFormat } from '../../hooks.ts';
import type { ConfirmWords } from '../content/confirms.ts';
import type { ReviewVersion, SetVersion } from './types.ts';

/** A long set lists this many items in the publish dialog, then says how many more. */
const LINES = 8;

/** What publishing does for a kind that says nothing of its own. */
const REACH = 'admin.inbox.publish.reach';

export function useSetConfirms(
  set: ContentSetDetail,
  versions: readonly ReviewVersion[],
  kinds: Readonly<Record<string, ContentKindView>>,
) {
  const t = useT();
  const f = useFormat();
  const title = set.title;

  /** An item in words: "Tip “welcome” (English)". */
  const name = (row: SetVersion) => {
    const view = kinds[row.kind];
    return t('admin.inbox.itemName', {
      kind: view ? t(view.label) : row.kind,
      key: row.key,
      language: f.language(row.locale),
    });
  };

  return {
    name,

    publish: (): ConfirmWords => {
      const lines = versions.slice(0, LINES).map((v) =>
        v.live
          ? t('admin.inbox.publish.replaces', {
              item: name(v.row),
              version: v.row.versionNo,
              live: v.live.versionNo,
            })
          : t('admin.inbox.publish.first', { item: name(v.row), version: v.row.versionNo }),
      );
      const more = versions.length - LINES;
      const flagged = versions.filter((v) => v.qa?.result === 'flagged');
      // Who gets the versions depends on the kind: a design is approved, content reaches people.
      const reach = new Set(set.versions.map((v) => kinds[v.kind]?.publishNote ?? REACH));
      return {
        title: t('admin.inbox.publish.title', { title }),
        changes: [
          t('admin.inbox.publish.count', { count: versions.length }),
          ...lines,
          ...(more > 0 ? [t('admin.inbox.publish.more', { count: more })] : []),
          ...flagged.map((v) => t('admin.generation.qa.approveFlagged', { item: name(v.row) })),
          ...[...reach].map((key) => t(key)),
        ],
        undo: t('admin.inbox.publish.undo'),
        ok: t('admin.inbox.publish.ok'),
        done: t('admin.inbox.publish.done', { title }),
      };
    },

    sendBackItem: (row: SetVersion, note: string): ConfirmWords => ({
      title: t('admin.generation.sendBackItem.confirmTitle', { key: row.key }),
      changes: [
        t('admin.generation.sendBackItem.change', { item: name(row), note }),
        t('admin.generation.sendBackItem.waits', { title }),
      ],
      undo: t('admin.generation.sendBackItem.undo'),
      ok: t('admin.inbox.sendBack.ok'),
      done: t('admin.generation.sendBackItem.done', { key: row.key }),
    }),
  };
}
