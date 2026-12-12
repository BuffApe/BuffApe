import { route } from '@buffcore/contracts';
import {
  CONTENT_ACTIONS,
  ExportRecordsQuery,
  ExportRecordsResult,
  ImportRecordsBody,
  ImportRecordsResult,
} from '@buffcore/contracts/content';

/**
 * Import's and export's routes (contract 4): their roles, MCP door and action mark from
 * `CONTENT_ACTIONS`. Export is a writer's read, offered to MCP; import is an editor's low-risk
 * write (drafts only), so a machine's call meets Ask first.
 */

const BASE = '/v1/admin/ext/publish';

export const exportRecords = route({
  name: 'export_records',
  roles: CONTENT_ACTIONS.export_records.roles,
  mcp: true,
  method: 'GET',
  path: `${BASE}/export`,
  query: ExportRecordsQuery,
  response: ExportRecordsResult,
  description:
    'Export records (docs, posts, pages) of one kind or all, in one language or all, as Markdown with front matter (a file a record) or JSON (one file). Each record once, marked with its status and whether it is the live version or the draft: the live one, or the draft with `drafts=true`. Import takes the same files back.',
});

export const importRecords = route({
  name: 'import_records',
  roles: CONTENT_ACTIONS.import_records.roles,
  action: CONTENT_ACTIONS.import_records.action,
  mcp: true,
  method: 'POST',
  path: `${BASE}/import`,
  body: ImportRecordsBody,
  response: ImportRecordsResult,
  description:
    'Import records as drafts, never published, from Markdown with front matter or JSON (the files an export gives). First a dry run (without `confirm`): nothing is saved, and each record says create, update, unchanged or refused, with the reason and a fingerprint. Then send the same files with `confirm: true` and the fingerprints by `ref`: each record is saved only while unchanged since the dry run, else refused with `draft_changed`. A record at an existing path in its language updates that record’s draft.',
});
