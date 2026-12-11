/** The chat lines naming what the after-turn check did (turn-check.ts), at most ten paths each. */
import { lineText } from './stream-text.ts';
import type { TurnCheck } from './turn-check-place.ts';

const SHOWN = 10;
const listed = (paths: string[]) => ({
  paths: paths
    .slice(0, SHOWN)
    .map((path) => path.replace(/[\p{Cc}\p{Cf}]/gu, ''))
    .join(', '),
  more: Math.max(0, paths.length - SHOWN),
});

const LINES = [
  ['undone', 'chat.lines.undone'],
  ['changedOutside', 'chat.lines.changedOutside'],
  ['refused', 'chat.lines.checkRefused'],
  ['unfinished', 'chat.lines.checkUnfinished'],
] as const;

/** The chat lines naming what the check undid, only found, refused, or could not finish. */
export const turnCheckLines = (check: TurnCheck): string[] =>
  LINES.filter(([field]) => check[field].length).map(([field, key]) =>
    lineText(key, listed(check[field])),
  );
