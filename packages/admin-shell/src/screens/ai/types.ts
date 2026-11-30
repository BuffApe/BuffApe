// What the AI views show: a call as the list has it, totals for the filters, and one call in full.
// The shapes are the routes' (`@buffcore/contracts/ai`).
import type {
  AI_STATUSES,
  AiCallDetail,
  AiCallRow,
  CallCheck,
  CallStep,
  CallTotals,
} from '@buffcore/contracts/ai';

export type AiStatus = (typeof AI_STATUSES)[number];

/** One call as AI › Calls lists it: its log row, and whether it streamed (it has steps). */
export type CallRow = AiCallRow;

/** The list's filters. `ref` matches any reference the product attached (a session or lesson ID). */
export interface AiCallFilters {
  purpose?: string;
  status?: AiStatus;
  ref?: string;
}

export type { AiCallDetail, CallCheck, CallStep, CallTotals };
