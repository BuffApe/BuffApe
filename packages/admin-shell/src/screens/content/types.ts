import type { ContentItem, ContentSet, ContentVersionRow } from '@buffcore/contracts/content';

/** A set in the sets list, with how many versions it holds. */
export type SetRow = ContentSet & { versionCount: number };

/** The set a version belongs to, as the item's screens name it. */
export type SetLink = Pick<ContentSet, 'id' | 'displayId' | 'title' | 'state'>;

/** A draft that is in no set yet, offered by "Add drafts". */
export type DraftChoice = Pick<ContentVersionRow, 'versionNo' | 'editedByHand'> &
  Pick<ContentItem, 'kind' | 'key' | 'locale'> & { versionId: string };

/** Why a save was refused: the server's message and the fields it names. */
export interface SaveProblem {
  message: string;
  issues?: readonly { path: string; message: string }[];
}
