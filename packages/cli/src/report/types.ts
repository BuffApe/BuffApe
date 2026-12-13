import type { ReportDraft, ReportInput, ReportResult } from '@buffcore/contracts/workbench';

/**
 * The two doors every surface uses (the studio's routes, `ape report draft|send`, and the two MCP
 * tools): one function each, never a second path. C9 implements them in `report/draft.ts` and
 * `report/send.ts`; C10's MCP tools call them through `report/index.ts`.
 *
 * `draftReport` builds the report, cleans every byte (`report/clean.ts`), saves it in the
 * product's `.ape/reports/` and returns it. Nothing leaves the computer.
 *
 * `sendReport` sends a draft that `draftReport` saved (by `id`): an id that is not a saved draft
 * is refused, so nothing is sent that the person did not see. Offline or a failure leaves the file
 * and answers `waiting`.
 */
export type ReportApi = {
  draftReport(input: ReportInput, root: string): Promise<ReportDraft>;
  sendReport(id: string, root: string): Promise<ReportResult>;
};
