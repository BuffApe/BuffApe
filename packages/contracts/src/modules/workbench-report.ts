import { z } from 'zod';

/**
 * Problem reports (C9's studio and terminal, C10's MCP tools). The studio talks only to its own
 * `ape` server: `POST /api/report/draft` builds and cleans a draft (nothing leaves the computer),
 * `POST /api/report/send` sends a draft the person saw. Only the local server talks to the home
 * (contract 5, `POST <home>/api/report`).
 */
export const reportDraftApi = '/api/report/draft';
export const reportSendApi = '/api/report/send';

/** What the person is telling us. An idea points to GitHub Discussions, it is not sent as a bug. */
export const reportKind = z.enum(['broke', 'confusing', 'idea']);
export type ReportKind = z.infer<typeof reportKind>;

/** One line of the details list, each removable before Send. */
/** Every detail line `ape` can produce, in the sheet's order; any other key is refused. */
export const REPORT_DETAIL_KEYS = [
  'from',
  'version',
  'system',
  'browser',
  'studio',
  'agent',
  'extensions',
  'servers',
  'errors',
  'log',
  'usage',
  'turn',
] as const;

export const reportDetail = z.object({
  /** A fixed key (`version`, `node`, `system`, `errors`, `server_log`, `usage_events`, `last_turn`…). */
  key: z.enum(REPORT_DETAIL_KEYS),
  /** Already cleaned: the home folder is `~`, the product's folder `<product>`, secrets masked. */
  value: z.string(),
  /** The person took this line out: it is never sent. */
  removed: z.boolean().default(false),
});
export type ReportDetail = z.infer<typeof reportDetail>;

/** What builds a draft. The studio, `ape report draft` and the MCP tool all send this one shape. */
export const reportInput = z.object({
  kind: reportKind,
  what: z.string().min(1),
  expected: z.string().optional(),
  /** An error state's code, filled in by a "Report this" link: `{ area, code }` from the events lists. */
  from: z.object({ area: z.string(), code: z.string() }).optional(),
  /** Tick to add the last agent turn, shown in full. Off by default. */
  lastTurn: z.boolean().default(false),
  /** For a reply; the letter's email is the default the studio fills in. */
  email: z.string().optional(),
  /** A PNG, base64, at most 2 MB, with the person's hiding boxes already drawn in. */
  picture: z.string().optional(),
});
export type ReportInput = z.infer<typeof reportInput>;

/** A draft, cleaned, saved in the product's `.ape/reports/<id>.json` (never committed). */
export const reportDraft = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  kind: reportKind,
  what: z.string(),
  expected: z.string().optional(),
  email: z.string().optional(),
  picture: z.string().optional(),
  details: z.array(reportDetail),
  /** The install ID, present only while usage sharing is on. */
  install: z.object({ id: z.uuid(), since: z.iso.datetime() }).optional(),
  /** sha256 of the exact body bytes shown when drafted: a send POSTs those bytes or nothing. */
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  /** The product-relative path the draft was saved to. */
  file: z.string(),
});
export type ReportDraft = z.infer<typeof reportDraft>;

/** Sent: the home's number and the GitHub link. Waiting: saved, goes when the studio is online. */
export const reportResult = z.discriminatedUnion('state', [
  z.object({ state: z.literal('sent'), number: z.string(), githubUrl: z.string().nullable() }),
  z.object({ state: z.literal('waiting'), file: z.string(), why: z.string() }),
]);
export type ReportResult = z.infer<typeof reportResult>;

export const reportSendBody = z.object({ id: z.string() });
