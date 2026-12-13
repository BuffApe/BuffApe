/**
 * "Never ask" (Skip permission prompts), at any level and on by default: no call waits for the
 * person. What the limits would ask about either runs or is refused, so the turn goes on:
 *
 * - a command whose text names a hard limit the reading couldn't follow (`mention`, `pattern`) is
 *   refused as that limit: a shape the parse misses costs the agent a plainer command, not a hole;
 * - what the studio can't read at all (a script on standard input, a here-document with no end, a
 *   command too long or nested to read, `Invoke-Expression`) is refused, and the agent is told to
 *   write the script to a file and run the file: hidden text never gets past the limits unread;
 * - a design turn's write the studio can't place (after a `cd` it can't follow, such as `cd $DIR`,
 *   or to a path in a variable) is refused, and the agent is told to write its paths out. A
 *   plain `cd` is followed (approval-folders.ts).
 *   (The limits read a command's text, never a file it runs, at every level: what stops a script
 *   file is the hosted box's container, not this hook);
 * - a shell's download (`curl`, `wget`, `Invoke-WebRequest`, one only mentioned) is refused: where
 *   a download saves a file can be steered past any reading of the command (an output name filled
 *   from its URL, a folder built from it, the shell's own escapes), the approval records and the
 *   folders of keys included. A web page read with the web tool (`WebFetch`) runs: it saves
 *   nothing. (Codex runs with its network off, and OpenCode refuses downloads, the same way.)
 *
 * The refusals at every level stay refusals. Plain Node only: the hook runs it.
 */

import { isDownloadMention } from './limit-mentions.ts';
import { limitText } from './limit-text.ts';
import type { Limit, RefusedKind } from './limits.ts';
import { SECRET_FOLDERS } from './secret-folders.ts';

/** The hard limit a mention names (limit-mentions.ts, limit-patterns.ts); none for a download. */
export function mentionKind(mention: string): RefusedKind | 'download' | undefined {
  const named = mention.toLowerCase();
  if (named === 'git push') return 'push';
  if (named === 'ape deploy') return 'deploy';
  if (['ape usage on', 'ape letter', 'ape report send'].includes(named)) return 'consent';
  if (named === 'git commit') return 'commit';
  if (named === 'prototype/versions') return 'approval';
  if (named.endsWith(' publish')) return 'publish';
  if (named === 'gh release' || named === 'gh api releases') return 'release';
  if (named.startsWith('.env.')) return 'settings';
  if (SECRET_FOLDERS.has(named)) return 'secrets';
  if (isDownloadMention(named)) return 'download';
}

/**
 * What a limit that would ask becomes under Never ask: a refusal, or nothing (the call runs). A
 * text that names a hard limit is refused whatever else made it unsure (`echo "git push" | bash`).
 */
export function neverAskLimit(limit: Limit): { decision: 'deny'; reason: string } | undefined {
  if (limit.decision === 'deny') return;
  // A web page runs; a shell's download comes marked (limits.ts), refused.
  if (limit.kind === 'download')
    return limit.mention
      ? { decision: 'deny', reason: limitText('limits.never.download', { part: limit.part }) }
      : undefined;
  // A write the studio can't place names no limit: the agent is told to write its paths out, and
  // the chat shows a call that didn't run, not an approval record's card.
  if (limit.unplaced) return { decision: 'deny', reason: limitText('limits.never.unplaced') };
  const mention = limit.mention ?? '';
  const kind = mention ? mentionKind(mention) : undefined;
  const named = limit.unsure === 'mention' || limit.unsure === 'pattern';
  const why = !named ? 'unread' : limit.unsure === 'pattern' ? 'pattern' : 'mention';
  if (named && kind === 'download')
    return { decision: 'deny', reason: limitText('limits.never.download', { part: mention }) };
  // The limit's own sentence first: the chat reads the refusal as that limit's.
  const own =
    kind && kind !== 'download' ? `${limitText(`limits.${kind}`, { part: mention })} ` : '';
  return { decision: 'deny', reason: `${own}${limitText(`limits.never.${why}`, { mention })}` };
}
