import { draftReport } from './draft.ts';
import { sendReport } from './send.ts';
import type { ReportApi } from './types.ts';

/** Problem reports' two doors (C9), for the studio's routes, `ape report` and `ape mcp` (C10). */
export const reportApi: ReportApi = { draftReport, sendReport };
export { removeDetails } from './send.ts';
export { draftReport, sendReport };
