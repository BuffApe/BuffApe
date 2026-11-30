// Words for the Inbox screens: an item's kind and how it ended, and who it is assigned to.
import { useT } from '@buffcore/i18n/react';

/** The operators' names by user ID, for showing who an item is assigned to. */
export type Names = Readonly<Record<string, string>>;

type Word = 'kinds' | 'resolutions';

/**
 * A kind or a resolution in words: `admin.inbox.kinds.<kind>` or `admin.inbox.resolutions.<how>`
 * from the catalogs (a product names its own there), or the value as it is.
 */
export function useWord() {
  const t = useT();
  return (word: Word, value: string) => {
    const key = `admin.inbox.${word}.${value}`;
    const label = t(key);
    return label === key ? value : label;
  };
}

/** Who an item is assigned to: nobody, you, a named operator, or someone we have no name for. */
export function useAssigneeLabel() {
  const t = useT();
  return (assigneeId: string | null, meId: string, names: Names) => {
    if (!assigneeId) return t('admin.inbox.assignee.nobody');
    if (assigneeId === meId) return t('admin.inbox.assignee.you');
    return names[assigneeId] ?? t('admin.inbox.assignee.someone');
  };
}
