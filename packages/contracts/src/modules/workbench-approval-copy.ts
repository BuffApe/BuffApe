import en from './workbench-approval.en.ts';
import es from './workbench-approval.es.ts';

/** The approval words in English and Spanish, one file each, so a browser bundle takes only its own. */
export { default as workbenchApprovalEnglish } from './workbench-approval.en.ts';
export { default as workbenchApprovalSpanish } from './workbench-approval.es.ts';

/** Person-facing approval wording shared by Studio and the terminal. */
export const workbenchApprovalCopy = { en, es } as const;
