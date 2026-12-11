/**
 * The record's one budget for every line that isn't traffic. Each kind has its own share of lines,
 * so no kind can crowd out another (decisions above all), and each line has a most it may take;
 * the shares run under one byte cap, their sum at the fullest. A line past its share is dropped
 * and counted; a line past its size is replaced by a short `oversize` note, counted as kept.
 * Plain Node only.
 */

export type BudgetKind = 'decisions' | 'config' | 'errors' | 'notes';

/** Each kind's lines, and the most bytes one of them may take. */
export const SHARES: Record<BudgetKind, { lines: number; bytes: number }> = {
  decisions: { lines: 2000, bytes: 2048 },
  config: { lines: 100, bytes: 2048 },
  // The stderr tail: 2,000 characters, escaped.
  errors: { lines: 100, bytes: 16 * 1024 },
  // Reaping and other notes: the traffic cap's line.
  notes: { lines: 100, bytes: 2048 },
};

/** The one byte cap over every share: about 6.1 MB. */
export const BYTE_CAP = Object.values(SHARES).reduce((sum, s) => sum + s.lines * s.bytes, 0);

export type Take = 'write' | 'oversize' | 'drop';

export interface Budget {
  /** Whether one line of a kind, so many bytes long, is written, written short, or dropped. */
  take(kind: BudgetKind, bytes: number): Take;
  /** Each kind's kept and dropped lines. */
  counts(): Record<BudgetKind, { kept: number; dropped: number }>;
}

export function createBudget(): Budget {
  let used = 0;
  const counts = Object.fromEntries(
    Object.keys(SHARES).map((kind) => [kind, { kept: 0, dropped: 0 }]),
  ) as Record<BudgetKind, { kept: number; dropped: number }>;
  return {
    take(kind, bytes) {
      const share = SHARES[kind];
      const count = counts[kind];
      const size = Math.min(bytes, share.bytes);
      if (count.kept >= share.lines || used + size > BYTE_CAP) {
        count.dropped += 1;
        return 'drop';
      }
      count.kept += 1;
      used += size;
      return bytes > share.bytes ? 'oversize' : 'write';
    },
    counts: () => structuredClone(counts),
  };
}
