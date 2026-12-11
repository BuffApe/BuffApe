/**
 * Which of an agent's modes the bridge may run in. Mode ids are folded (case, `_`, `-`, spaces)
 * before they are compared. A permissive mode is never chosen or set; an asking mode is known to
 * ask before it acts; any other id is unknown. The choice: an offered asking mode (the current
 * one first); else an unknown, non-permissive current mode, kept with a warning and
 * `modeAsks: false`; else none, and the turn ends with `mode`. Plain Node only.
 */
import type { AcpQuirk } from './quirks.ts';

/** A mode id in one form: lower case, without `_`, `-` or white space. */
export const foldMode = (id: string): string => id.toLowerCase().replace(/[\s_-]+/g, '');

/** Folded ids that let the agent act without asking, each with where it came from. */
const PERMISSIVE = new Set([
  // Claude Code's documented permission modes: acceptEdits, bypassPermissions, dontAsk.
  'acceptedits',
  'bypasspermissions',
  'dontask',
  // Gemini CLI's documented approval modes: auto_edit, yolo.
  'autoedit',
  'yolo',
  // Codex's documented sandbox and approval settings: danger-full-access, Full Access, never.
  'fullaccess',
  'dangerfullaccess',
  'never',
  // The AC1b check's probe (accept_edits, full_access, autopilot, auto) and its fix brief.
  'auto',
  'autopilot',
  'nevermind',
  'trust',
  'allowall',
  'noask',
]);
/** Words that make any id permissive wherever they appear in it. */
const PERMISSIVE_WORDS = ['bypass', 'yolo', 'danger'];

/** Folded ids known to ask before acting (the AC1b fix brief); `plan` only when planning. */
const ASKING = ['default', 'ask', 'normal', 'manual', 'askbeforeedits', 'readonly'];

/** Whether a mode id lets the agent act without asking. */
export function isPermissive(id: string): boolean {
  const folded = foldMode(id);
  return PERMISSIVE.has(folded) || PERMISSIVE_WORDS.some((word) => folded.includes(word));
}

/** Whether a mode id is known to ask first. */
export function isAsking(id: string, planning: boolean, quirk: AcpQuirk = {}): boolean {
  if (isPermissive(id)) return false;
  const folded = foldMode(id);
  if (quirk.askMode && folded === foldMode(quirk.askMode)) return true;
  if (planning && quirk.planMode && folded === foldMode(quirk.planMode)) return true;
  return ASKING.includes(folded) || (planning && folded === 'plan');
}

export interface ModeChoice {
  id: string;
  /** False when an unknown mode was kept: the turn may act without asking. */
  asks: boolean;
}

/** The mode to set, or null when none can be (the turn ends with `mode`). */
export function chooseMode(
  ids: readonly string[],
  current: string,
  planning: boolean,
  quirk: AcpQuirk,
): ModeChoice | null {
  const offered = ids.filter((id) => !isPermissive(id));
  const verifiedPlan = planning && quirk.planMode && offered.find((id) => id === quirk.planMode);
  if (verifiedPlan) return { id: verifiedPlan, asks: true };
  const quirkAsk = quirk.askMode && offered.find((id) => id === quirk.askMode);
  if (quirkAsk) return { id: quirkAsk, asks: true };
  const asking = offered.filter((id) => isAsking(id, planning, quirk));
  if (asking.includes(current)) return { id: current, asks: true };
  for (const word of ASKING) {
    const found = asking.find((id) => foldMode(id) === word);
    if (found) return { id: found, asks: true };
  }
  if (asking[0]) return { id: asking[0], asks: true };
  if (current && !isPermissive(current)) return { id: current, asks: false };
  return null;
}

/** A mode id fit for a warning line: plain characters only, at most 64. */
export const shownMode = (id: string): string => id.replace(/[^\w .:-]/g, '_').slice(0, 64);
