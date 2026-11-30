import { artifact } from './plan-artifact.ts';
import { withoutComments } from './plan-files.ts';

const MAX_LINES = 50;
const MAX_LENGTH = 300;

/** The bullet lines of `plan/not-this.md`: comments stripped, 50 lines of 300 characters at most. */
export function parseNotThis(text: string): string[] {
  const lines: string[] = [];
  for (const line of withoutComments(text).split(/\r?\n/)) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)?.[1]?.trim();
    if (bullet) lines.push(bullet.slice(0, MAX_LENGTH));
    if (lines.length === MAX_LINES) break;
  }
  return lines;
}

/** What the product will not do; null when the file is missing, unreadable, linked or too big. */
export const readNotThis = (root: string): Promise<string[] | null> =>
  artifact(root, 'not-this.md', parseNotThis);
