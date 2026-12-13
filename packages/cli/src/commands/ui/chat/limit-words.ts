/**
 * One command part's own limits, read from its words: a folder of sign-ins or keys, production
 * settings, `git push`, `ape deploy`, publishing, the approval records, a design turn's commit
 * and a download. Plain Node only: the hook runs it.
 */
import { relative, resolve } from 'node:path';
import { programName } from './command-parts.ts';
import { commitWords, designAutopilot, designWork, type Turn } from './commit-limits.ts';
import { recordsLimit } from './git-pathspecs.ts';
import { subcommand, subcommandAt } from './git-words.ts';
import type { Limit } from './limits.ts';
import { publishLimit } from './publish-limits.ts';
import { holdsSecrets } from './secret-folders.ts';

const DOWNLOADS =
  /(?:^|[\s"'`=\\/])(?:curl|wget2?|aria2c|iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer)(?:\.exe)?(?=$|[\s"'`])/i;
export const PRODUCTION =
  /(?:^|[\\/\s"'=])\.env\.(?:production|prod|staging)(?:\.[\w.-]*)?(?=$|[\s"'<>])/i;
/**
 * A path that names a folder of sign-ins or keys. Only the part below the folder it shares with
 * the turn's folder counts, so a product kept under such a folder still works.
 */
export function secretPath(path: string, cwd: string): boolean {
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const expanded = path.replace(/^~(?=$|[\\/])/, home);
  // Below the common folder only: from a sibling, `../../.ssh` still names `.ssh`.
  return holdsSecrets(relative(cwd, resolve(cwd, expanded)));
}

/** A word worth reading as a path: it has a separator, or starts like a hidden or home folder. */
const pathLike = (word: string) => /[\\/]/.test(word) || /^[.~]/.test(word);

/** A commit's or tag's message is words, not a command or a path: `git commit -m "…"`. */
function withoutMessages(words: string[]): string[] {
  const git = words.findIndex((word) => programName(word) === 'git');
  const sub = git < 0 ? undefined : subcommandAt(words, git + 1);
  if (sub?.name !== 'commit' && sub?.name !== 'tag') return words;
  const at = sub.at;
  return words.filter(
    (_, index) => index <= at || !/^(?:-[A-Za-z]*m|--message)$/.test(words[index - 1] ?? ''),
  );
}

export function wordsLimit(
  words: string[],
  cwd: string,
  turn?: Turn,
  moved = false,
): Omit<Limit, 'part'> | undefined {
  const names = words.map(programName);
  const checked = withoutMessages(words);
  if (checked.some((word) => pathLike(word) && secretPath(word, cwd)))
    return { decision: 'deny', kind: 'secrets' };
  if (checked.some((word) => PRODUCTION.test(word))) return { decision: 'deny', kind: 'settings' };
  const git = names.indexOf('git');
  // `git send-pack` is the plumbing under `git push`.
  const sub = git >= 0 ? subcommand(words, git + 1) : undefined;
  // `git subtree push` pushes too.
  const subtreePush =
    sub === 'subtree' && subcommand(words, words.indexOf('subtree', git) + 1) === 'push';
  if (sub === 'push' || sub === 'send-pack' || subtreePush)
    return { decision: 'deny', kind: 'push' };
  const ape = names.findIndex(
    (name, i) => name === 'ape' || /^@buffcore\/cli(?:@|$)/i.test(words[i] ?? ''),
  );
  if (ape >= 0) {
    const next = subcommand(words, ape + 1);
    const after = (word: string) => subcommand(words, words.indexOf(word, ape) + 1);
    const server = next === 'server' && after('server');
    if (next === 'deploy' || server === 'deploy') return { decision: 'deny', kind: 'deploy' };
    // The person's own yes, given in the studio: `ape usage off` stays the agent's to run.
    if (next === 'letter' || (next === 'usage' && after('usage') === 'on'))
      return { decision: 'deny', kind: 'consent' };
    if (next === 'report' && after('report') === 'send')
      return { decision: 'deny', kind: 'consent' };
  }
  const published = publishLimit(checked);
  if (published) return { decision: 'deny', kind: published };
  // A refusal first: the commit's before the records' question (`--pathspec-from-file`).
  const design = designWork(turn);
  const records = recordsLimit(checked, cwd, { root: turn?.root, design, moved });
  if (records?.decision === 'deny') return records;
  if (designAutopilot(turn) && commitWords(words)) return { decision: 'deny', kind: 'commit' };
  if (records) return records;
  if (checked.some((word) => DOWNLOADS.test(word))) return { decision: 'ask', kind: 'download' };
  // `certutil -urlcache` fetches a URL; its other uses read local files.
  if (names.includes('certutil') && words.some((word) => /^[-/]urlcache$/i.test(word)))
    return { decision: 'ask', kind: 'download' };
}
