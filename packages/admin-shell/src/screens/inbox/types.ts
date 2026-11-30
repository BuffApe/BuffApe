import type { ContentSetDetail, ContentVersion } from '@buffcore/contracts/content';
import type { ReactNode } from 'react';
import type { ItemQa } from '../content/generation-types.ts';

/** One version in a set, with the kind, key and language of the item it belongs to. */
export type SetVersion = ContentSetDetail['versions'][number];

/** A version of a set, ready to show: its content, and the live version to compare it with. */
export interface ReviewVersion {
  row: SetVersion;
  /** The version's content. */
  content?: unknown;
  /** The version live now for this item, when the set hasn't replaced it yet. */
  live?: Pick<ContentVersion, 'id' | 'versionNo' | 'state' | 'setId'> & { content: unknown };
  /** Loading or an error, shown in place of the content. */
  state?: ReactNode;
  /** A generated version's code checks and AI QA (the `generation` feature). */
  qa?: ItemQa;
}
