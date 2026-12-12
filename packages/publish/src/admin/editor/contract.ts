// The editor's own route: a record's draft rendered as its page will look, for the preview button.
import { route, zId } from '@buffcore/contracts';
import { CONTENT_ACTIONS } from '@buffcore/contracts/content';
import { z } from 'zod';

export const previewRecord = route({
  name: 'preview_record',
  // Whoever may read the record may see its draft as a page.
  roles: CONTENT_ACTIONS.get_record.roles,
  method: 'GET',
  path: '/v1/admin/ext/publish/records/:itemId/preview',
  params: z.object({ itemId: zId }),
  response: z.object({ html: z.string() }),
  description:
    'A record’s draft (else its live version) rendered as its page will look, with a preview banner and `noindex`. Never cached and never on a public path.',
  closedBecause: 'A person’s preview in the console; machines read the record itself.',
});

/** A block as the editor knows it: its form comes from `settings`, a JSON Schema (null: none). */
export const EditorBlock = z.object({
  type: z.string(),
  version: z.number().int(),
  labelKey: z.string().nullable(),
  /** The picker's group label key, when the block names one. */
  groupKey: z.string().nullable(),
  settings: z.record(z.string(), z.unknown()).nullable(),
});
export type EditorBlock = z.infer<typeof EditorBlock>;

export const EditorKind = z.object({
  kind: z.string(),
  pathPrefix: z.string().nullable(),
  /** The blocks its bodies may use; null: every block. */
  blocks: z.array(z.string()).nullable(),
});
export type EditorKind = z.infer<typeof EditorKind>;

export const getEditor = route({
  name: 'get_editor',
  roles: CONTENT_ACTIONS.get_record.roles,
  method: 'GET',
  path: '/v1/admin/ext/publish/editor',
  response: z.object({ kinds: z.array(EditorKind), blocks: z.array(EditorBlock) }),
  description:
    'What the block editor needs from this release: the record kinds (prefix, allowed blocks) and each block’s version, label and settings schema.',
  closedBecause: 'The console’s editor; machines read the contract’s block list in code.',
});
