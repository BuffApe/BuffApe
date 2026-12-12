import { z } from 'zod';
import { zId, zLocale } from '../common.ts';
import type { ActionMark } from '../route.ts';
import type { Dial } from './automation.ts';
import { Body } from './content-blocks.ts';
import {
  ContentRecord,
  ContentRecordDetail,
  RecordContent,
  zPath,
  zRevision,
} from './content-records.ts';
import { MENU_KEYS, Navigation } from './content-render.ts';
import { zKind } from './content-schemas.ts';

/**
 * Action names and dials (docs/plans/content-contracts.md, contract 4). Each action is one
 * function behind four doors (admin, API, MCP, agent). Its route, in `@buffcore/publish`, takes
 * the name, roles, `action` mark and `mcp` from `CONTENT_ACTIONS`, and its body from the schema
 * below; its key is the package's, `publish.<name>` (the MCP tool `publish_<name>`).
 */

/**
 * The operator roles Content adds (`publish` contributes them, with these plain names; another
 * package naming one shares it). Owner may do everything, as everywhere.
 */
export const CONTENT_ROLES = ['writer', 'editor', 'owner'] as const;
export type ContentRole = (typeof CONTENT_ROLES)[number];

const WRITER = ['writer', 'editor', 'owner'] as const;
const EDITOR = ['editor', 'owner'] as const;
const OWNER = ['owner'] as const;

/** An action's declaration: what its route says, and the dial a machine meets with no rule. */
export interface ContentActionDecl {
  roles: readonly ContentRole[];
  /** Offered to machines (API keys, MCP clients) and agents. */
  mcp: boolean;
  /** Absent for a read: reads have no dial. */
  action?: ActionMark;
}

/**
 * Every content action and read, by name (`publish.<name>`; the MCP tool `publish_<name>`). The
 * default dial follows the risk, as for every action (`defaultContentDial`).
 */
export const CONTENT_ACTIONS = {
  list_records: { roles: WRITER, mcp: true },
  get_record: { roles: WRITER, mcp: true },
  export_records: { roles: WRITER, mcp: true },
  create_record: { roles: WRITER, mcp: true, action: { risk: 'low' } },
  update_record: { roles: WRITER, mcp: true, action: { risk: 'low' } },
  upload_media: { roles: WRITER, mcp: true, action: { risk: 'low' } },
  request_publish: { roles: WRITER, mcp: true, action: { risk: 'low' } },
  list_requests: { roles: EDITOR, mcp: true },
  publish_record: { roles: EDITOR, mcp: true, action: { risk: 'high' } },
  unpublish_record: { roles: EDITOR, mcp: true, action: { risk: 'high' } },
  schedule_record: { roles: EDITOR, mcp: true, action: { risk: 'high' } },
  roll_back_record: { roles: EDITOR, mcp: true, action: { risk: 'high' } },
  // A save goes live at once, like a publish.
  update_navigation: { roles: EDITOR, mcp: true, action: { risk: 'high' } },
  update_redirects: { roles: EDITOR, mcp: true, action: { risk: 'high' } },
  // The picture a page's share card shows when the page names none: undone by setting it again.
  set_share_image: { roles: EDITOR, mcp: true, action: { risk: 'low' } },
  import_records: { roles: EDITOR, mcp: true, action: { risk: 'low' } },
  delete_record: { roles: OWNER, mcp: false, action: { risk: 'high', alwaysHuman: true } },
  // History (a record's versions) and the media library.
  list_versions: { roles: WRITER, mcp: true },
  get_version: { roles: WRITER, mcp: true },
  restore_version: { roles: WRITER, mcp: true, action: { risk: 'low' } },
  list_media: { roles: WRITER, mcp: true },
  set_media_alt: { roles: WRITER, mcp: true, action: { risk: 'low' } },
  remove_media: { roles: EDITOR, mcp: true, action: { risk: 'high' } },
} as const satisfies Record<string, ContentActionDecl>;
export type ContentActionName = keyof typeof CONTENT_ACTIONS;

/** Draft for a high-risk action, Ask first for a low-risk one (automation's rule, unchanged). */
export const defaultContentDial = (name: ContentActionName): Dial | null => {
  const decl: ContentActionDecl = CONTENT_ACTIONS[name];
  if (!decl.action) return null;
  return decl.action.risk === 'high' ? 'draft' : 'ask_first';
};

// Bodies at the edge. A record is addressed by its item ID; a locale variant is its own item.

export const CreateRecordBody = z.object({
  kind: zKind,
  locale: zLocale,
  /** Content's key; omitted, made from the path. */
  key: z.string().optional(),
  /** The item it translates, to start a locale variant. */
  sourceItemId: zId.optional(),
  content: RecordContent,
});

/** Replaces the draft (or starts one from the live version). `body` and `fields` are whole. */
export const UpdateRecordBody = z.object({
  content: RecordContent.partial().extend({ body: Body.optional() }),
  /** The record's `draftVersionId` the editor opened (null with no draft): refused when another save came first. */
  baseVersionId: zId.nullable(),
  /** The draft's revision the editor opened (null with no draft): refused when another save came first. */
  revision: zRevision.nullable(),
});

/**
 * Publishes the record's draft now (a one-record set, approved by the caller): the revision the
 * caller saw, so text saved after it (by a writer, while a call waited) is never published unseen.
 */
export const PublishRecordBody = z.object({ versionId: zId, revision: zRevision });

/** Asks an editor to publish the record's draft: one open inbox item, resolved when it publishes. */
export const RequestPublishBody = z.object({
  versionId: zId,
  revision: zRevision,
  note: z.string().trim().max(1000).optional(),
});

/** An open request to publish: its note, who asked (a person, or an API key's ID) and when. */
export const RecordRequest = z.object({
  note: z.string().nullable(),
  by: z.string(),
  at: z.iso.datetime(),
});
export type RecordRequest = z.infer<typeof RecordRequest>;

/** A record as `get_record` gives it: with the open request to publish it, if any. */
export const RecordWithRequest = ContentRecordDetail.extend({
  requested: RecordRequest.nullable(),
});
export type RecordWithRequest = z.infer<typeof RecordWithRequest>;

/** One open request in an editor's list: the record and the request. */
export const PublishRequestRow = RecordRequest.extend({
  /** The request's inbox item. */
  id: zId,
  displayId: z.string(),
  record: ContentRecord,
});
export type PublishRequestRow = z.infer<typeof PublishRequestRow>;

/** Takes the record down; its versions stay, and publishing again brings it back. */
export const UnpublishRecordBody = z.object({});

/** Sets when the draft publishes, or clears the schedule with `publishAt: null`. */
export const ScheduleRecordBody = z.object({
  versionId: zId,
  revision: zRevision,
  publishAt: z.iso.datetime().nullable(),
});

/** Puts back the version live before the current one (content's roll back of its set). */
export const RollBackRecordBody = z.object({});

/** Deletes the record and every version; its path becomes free. Always a person, in the console. */
export const DeleteRecordBody = z.object({ confirmPath: zPath });

/**
 * Adds an upload (from `uploads`, kind `content_media`) to the media library. A `decorative`
 * picture needs no alt text (its alt is empty) and isn't on the missing-alt list.
 */
export const UploadMediaBody = z.object({
  uploadId: zId,
  alt: z.string().trim().max(300),
  title: z.string().trim().max(200).optional(),
  decorative: z.boolean().default(false),
});

/** Makes an old version the record's draft; `replaceDraft` confirms replacing a newer draft. */
export const RestoreVersionBody = z.object({
  versionId: zId,
  /** The draft's revision the editor opened (null with no draft): refused when another save came first. */
  revision: zRevision.nullable(),
  replaceDraft: z.boolean().default(false),
});

/** The media library, or only media with no alt text that aren't decorative. */
export const ListMediaQuery = z.object({ missingAlt: z.stringbool().default(false) });

/** Sets a medium's alt text, or marks it decorative (its alt then empty). */
export const SetMediaAltBody = z.object({
  alt: z.string().trim().max(300),
  decorative: z.boolean().default(false),
});

/** Takes a medium out of the library and deletes its file; refused while records use it. */
export const RemoveMediaBody = z.object({});

/**
 * Replaces one menu in one language; it goes live at once. `revision` is the menu's as read (null
 * when the language has no menu of its own yet): a save since is refused.
 */
export const UpdateNavigationBody = z.object({
  key: z.enum(MENU_KEYS),
  locale: zLocale,
  revision: zRevision.nullable(),
  navigation: Navigation,
});
