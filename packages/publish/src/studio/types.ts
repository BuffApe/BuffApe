// What the studio's Content place reads (plain TypeScript: the studio's local server passes it to
// the page as JSON, and the page keeps its own copy of these shapes). Everything here is read from
// the composition's registries and the development database; nothing is a hand-written list.

/** How many records use something: live ones (their published version) and drafts. */
export interface Usage {
  live: number;
  drafts: number;
}

/** A field of a record kind, and where it comes from. */
export interface StudioField {
  name: string;
  /** `text`, `path`, `blocks`, `list`, `bool`, `number`, `date`, `id` or `other`. */
  type: string;
  /** `required`, `optional`, or `default` with its value as JSON. */
  need: 'required' | 'optional' | 'default';
  default?: string;
  /** Every record's (`core`), the kind's own (`piece`), or added by the product (`product`). */
  origin: 'core' | 'piece' | 'product';
}

export interface StudioKind {
  kind: string;
  /** The package that declares it. */
  piece: string;
  layout: string;
  /** The path rule: `/blog/<slug>`, or `/<path>` for any free path. */
  path: string;
  listed: boolean;
  /** Whether it has an RSS feed of its published records. */
  feed: boolean;
  fields: StudioField[];
  usage: Usage;
}

/** A role and the content actions it gains (beyond the roles below it). */
export interface StudioRole {
  role: string;
  actions: string[];
  /** The actions a machine (an MCP client) may call. */
  machines?: true;
}

/** A block whose code is ahead of the stored data, and what the deploy check says about it. */
export interface StudioChange {
  /** The oldest stored version, and the code's. */
  from: number;
  to: number;
  /** Records holding an older version (live or draft versions). */
  total: number;
  /** Of those, how many the deploy check refuses. */
  breaking: StudioBreak[];
  /** Every version of this block the check refuses (`breaking` lists the first `SHOWN`). */
  failing: number;
  /** The whole check's verdict, every block's records counted: false refuses the deploy. */
  passed: boolean;
  checkedAt: string;
}

export interface StudioBreak {
  itemId: string;
  path: string | null;
  state: 'draft' | 'published' | 'previous';
  problem: string;
  /** The first field path the problem names, under the block's settings. */
  where?: string;
  /** That field's own message, in words (`Too long: at most 600 characters`). */
  detail?: string;
}

export interface StudioBlock {
  type: string;
  piece: string;
  version: number;
  labelKey?: string;
  /** `labelKey` in the product's language. */
  label?: string;
  /** The block drawn with sample content by its renderer; null when it draws nothing. */
  html: string | null;
  usage: Usage;
  change?: StudioChange;
}

export interface StudioTemplate {
  key: string;
  kind: string;
  piece: string;
  label: string;
  blocks: number;
  /** The template's own body, drawn by the renderers. */
  html: string;
}

export interface StudioPiece {
  key: string;
  kinds: string[];
  blocks: number;
  templates: number;
  usage: Usage;
}

/** Starter drafts made from a piece's templates on the first run. */
export interface StarterRecord {
  piece: string;
  at: string;
  made: { itemId: string; title: string; path: string; template: string }[];
  seen: boolean;
}

export interface StudioContent {
  pieces: StudioPiece[];
  kinds: StudioKind[];
  roles: StudioRole[];
  blocks: StudioBlock[];
  templates: StudioTemplate[];
  /** The renderers' styles, for the scenes. */
  css: string;
  /** Starter drafts made by this read (empty when none were new). */
  starters: StarterRecord[];
}

/** What the studio's server finds in the composition, under `publish.studio`. */
export interface ContentStudio {
  read(ctx: import('@buffcore/server').Ctx): Promise<StudioContent>;
  startDraft(
    ctx: import('@buffcore/server').Ctx,
    key: string,
  ): Promise<{ itemId: string; path: string }>;
}
