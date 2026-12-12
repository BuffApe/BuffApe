// What the studio's Content place shows, as the studio's server sends it (`GET /api/content`): the
// pieces installed and those still to add, and publish's own read of the product's content
// (`packages/publish/src/studio/types.ts`, kept in step by hand: the page has no dependency on it).

export interface Usage {
  live: number;
  drafts: number;
}

export interface ContentField {
  name: string;
  type: string;
  need: 'required' | 'optional' | 'default';
  default?: string;
  origin: 'core' | 'piece' | 'product';
}

export interface ContentKind {
  kind: string;
  piece: string;
  layout: string;
  path: string;
  listed: boolean;
  feed: boolean;
  fields: ContentField[];
  usage: Usage;
}

export interface ContentRole {
  role: string;
  actions: string[];
  machines?: true;
}

export interface ContentBreak {
  itemId: string;
  path: string | null;
  state: 'draft' | 'published' | 'previous';
  problem: string;
  where?: string;
  /** The field's own message, in words. */
  detail?: string;
}

export interface ContentChange {
  from: number;
  to: number;
  total: number;
  breaking: ContentBreak[];
  failing: number;
  /** The whole check's verdict, every block's records counted. */
  passed: boolean;
  checkedAt: string;
}

export interface ContentBlock {
  type: string;
  piece: string;
  version: number;
  labelKey?: string;
  /** Its name from the piece's catalog (`labelKey`), in the product's language. */
  label?: string;
  html: string | null;
  usage: Usage;
  change?: ContentChange;
}

export interface ContentTemplate {
  key: string;
  kind: string;
  piece: string;
  label: string;
  blocks: number;
  html: string;
}

export interface ContentPiece {
  key: string;
  kinds: string[];
  blocks: number;
  templates: number;
  usage: Usage;
}

export interface ContentRead {
  pieces: ContentPiece[];
  kinds: ContentKind[];
  roles: ContentRole[];
  blocks: ContentBlock[];
  templates: ContentTemplate[];
  css: string;
}

/** The pieces BuffCore knows. */
export type PieceKey = 'docs' | 'blog' | 'site' | 'publish';
export const PIECES: readonly PieceKey[] = ['docs', 'blog', 'site', 'publish'];

export interface ContentAnswer {
  installed: { key: PieceKey; version: string | null }[];
  available: PieceKey[];
  /** The checkout's branch the read ran on; null when detached or unknown. */
  branch: string | null;
  adminUrl: string;
  content: ContentRead | null;
}

/** The place's calls to the studio's server. */
export interface ContentActions {
  /** Each read opens the product anew, so Check again reads newer block code. */
  read(signal?: AbortSignal): Promise<ContentAnswer | { error: string; message?: string }>;
  draft(template: string): Promise<{ url: string } | { error: string; message?: string }>;
}
