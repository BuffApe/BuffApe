// What each Content write asks before it is sent: exactly what changes, how to undo it. The
// containers add the write (`run`) and pass the rest to `useConfirm().ask`; the prototype's scenes
// show the same words. Rolling back and removing say what set review in the Inbox says.
import type { ContentItem, ContentSetDetail } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ConfirmSpec } from '../../components/ConfirmDialog.tsx';
import { useFormat } from '../../hooks.ts';
import type { SetVersion } from '../inbox/types.ts';
import { type Kinds, useKindName } from './labels.tsx';
import type { NewSet } from './NewSetSheet.tsx';
import type { DraftChoice } from './types.ts';

/** A confirm's words, without the write. */
export type ConfirmWords = Omit<ConfirmSpec, 'run'>;

type Named = Pick<ContentItem, 'kind' | 'key' | 'locale'>;

/** A long list of drafts names this many, then says how many more. */
const LINES = 8;

export function useContentConfirms(kinds: Kinds) {
  const t = useT();
  const f = useFormat();
  const kindName = useKindName(kinds);
  /** An item in words: "Tip “welcome” (English)". */
  const name = (item: Named) =>
    t('admin.inbox.itemName', {
      kind: kindName(item.kind),
      key: item.key,
      language: f.language(item.locale),
    });

  return {
    /** Save what was written as the item's draft: replacing the draft, or starting one. */
    saveDraft: (
      item: Named,
      draft: { versionNo: number } | undefined,
      next: number,
    ): ConfirmWords => ({
      title: t('admin.content.save.title', { item: name(item) }),
      changes: [
        draft
          ? t('admin.content.save.replaces', { item: name(item), version: draft.versionNo })
          : t('admin.content.save.starts', { item: name(item), version: next }),
        t('admin.content.save.reach'),
      ],
      undo: t('admin.content.save.undo'),
      ok: t('admin.content.edit.save'),
      done: t('admin.content.save.done'),
    }),

    addLanguage: (item: Named, locale: string): ConfirmWords => {
      const words = { item: name(item), language: f.language(locale) };
      return {
        title: t('admin.content.addLanguage.confirmTitle', words),
        changes: [
          t('admin.content.addLanguage.change', { ...words, source: f.language(item.locale) }),
          t('admin.content.addLanguage.until', { ...words, source: f.language(item.locale) }),
        ],
        undo: t('admin.content.addLanguage.undo'),
        ok: t('admin.content.addLanguage.ok'),
        done: t('admin.content.addLanguage.done', words),
      };
    },

    newSet: (set: NewSet): ConfirmWords => ({
      title: t('admin.content.newSet.confirmTitle', { title: set.title }),
      changes: [
        t('admin.content.newSet.change', { title: set.title, kind: kindName(set.kind) }),
        ...(set.locale
          ? [t('admin.content.newSet.translation', { language: f.language(set.locale) })]
          : []),
      ],
      undo: t('admin.content.newSet.undo'),
      ok: t('admin.content.newSet.ok'),
      done: t('admin.content.newSet.done', { title: set.title }),
    }),

    addDrafts: (
      set: Pick<ContentSetDetail, 'title'>,
      drafts: readonly DraftChoice[],
    ): ConfirmWords => {
      const more = drafts.length - LINES;
      return {
        title: t('admin.content.addDrafts.title', { title: set.title }),
        changes: [
          t('admin.content.addDrafts.count', { count: drafts.length }),
          ...drafts
            .slice(0, LINES)
            .map((d) => t('admin.content.addDrafts.item', { item: name(d), version: d.versionNo })),
          ...(more > 0 ? [t('admin.inbox.publish.more', { count: more })] : []),
          t('admin.content.addDrafts.oneSet'),
        ],
        undo: t('admin.content.addDrafts.undo'),
        ok: t('admin.content.addDrafts.ok'),
        done: t('admin.content.addDrafts.done', { count: drafts.length }),
      };
    },

    remove: (set: Pick<ContentSetDetail, 'title'>, version: SetVersion): ConfirmWords => ({
      title: t('admin.inbox.remove.title', { key: version.key }),
      changes: [
        t('admin.inbox.remove.change', { item: name(version), title: set.title }),
        t('admin.inbox.remove.kept'),
      ],
      undo: t('admin.content.remove.undo'),
      ok: t('admin.inbox.remove.ok'),
      done: t('admin.inbox.remove.done', { key: version.key }),
    }),

    submit: (set: ContentSetDetail): ConfirmWords => ({
      title: t('admin.content.submit.title', { title: set.title }),
      changes: [
        t('admin.content.submit.count', { count: set.versions.length }),
        t('admin.content.submit.inbox'),
        t('admin.content.submit.reach'),
      ],
      undo: t('admin.content.submit.undo'),
      ok: t('admin.content.submit.action'),
      done: t('admin.content.submit.done', { title: set.title }),
    }),

    rollBack: (set: ContentSetDetail): ConfirmWords => ({
      title: t('admin.inbox.rollBack.title', { title: set.title }),
      changes: [
        t('admin.inbox.rollBack.count', { count: set.versions.length }),
        t('admin.inbox.rollBack.change'),
      ],
      undo: t('admin.inbox.rollBack.undo'),
      danger: true,
      ok: t('admin.inbox.rollBack.ok'),
      done: t('admin.inbox.rollBack.done', { title: set.title }),
    }),
  };
}
