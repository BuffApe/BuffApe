import { openCodeWildcard } from '../../agents/patterns.ts';
import { COMMITS, designAutopilot } from './commit-limits.ts';
import { claudeRules, holdFiles, turnWriteDenials } from './permissions.ts';
import {
  LIMIT_COMMANDS,
  noCommitPatterns,
  PRODUCTION_FILES,
  STASH_READS,
} from './planning-limits.ts';
import type { TurnOptions } from './prompt.ts';
import { enclosingSecrets, homeSecret, SECRET_FOLDERS } from './secret-folders.ts';
import { verificationCommands, verifiesProduct } from './verification.ts';

const deny = (patterns: string[]) => Object.fromEntries(patterns.map((path) => [path, 'deny']));

/**
 * The limits as OpenCode rules, at every level: OpenCode has no hook, so its own deny rules are
 * what holds them, and `--auto` keeps explicit denies. Commands match by their text (a prefix,
 * then anything), secret folders and production settings by path; its web fetch tool is off.
 */
const LIMIT_SHELL = deny(LIMIT_COMMANDS.flatMap((command) => [command, `${command} *`]));
const LIMIT_FILES = deny([
  ...[...SECRET_FOLDERS].map((folder) => openCodeWildcard(`${folder}/`)),
  ...PRODUCTION_FILES.map((file) => `*${file}`),
]);

/** What every OpenCode turn denies for the limits: commands, and files for read and edit alike. */
export const OPENCODE_LIMITS = { bash: LIMIT_SHELL, files: LIMIT_FILES };

/**
 * A design or planning turn that asks nobody (Autopilot, or Skip permission prompts) makes no
 * commit, as the Claude hook holds it (commit-limits.ts). OpenCode has no hook, so the commit
 * patterns (planning-limits.ts) are denied by their text; listing and showing the stash only
 * read, so they run (the last matching rule wins).
 */
export const OPENCODE_NO_COMMIT = {
  ...deny(noCommitPatterns(COMMITS)),
  ...Object.fromEntries(STASH_READS.map((pattern) => [pattern, 'allow'])),
};

/**
 * The file limits for one turn's folder. A secret folder's name the folder lies in (a product
 * kept under `secrets/`) is denied inside the product (by its path from the disk's root, or at
 * the product's top from the project) and in the person's home, not around the product.
 */
export function openCodeLimitFiles(folder: string): Record<string, string> {
  const enclosing = enclosingSecrets(folder);
  if (!enclosing.length) return LIMIT_FILES;
  const root = folder.replaceAll('\\', '/');
  return deny([
    ...[...SECRET_FOLDERS].flatMap((name) => {
      if (!enclosing.includes(name)) return [openCodeWildcard(`${name}/`)];
      const home = homeSecret(name, folder)?.replaceAll('\\', '/');
      return [`${root}/*${name}/*`, `${name}/*`, ...(home ? [`${home}/*`] : [])];
    }),
    ...PRODUCTION_FILES.map((file) => `*${file}`),
  ]);
}

/**
 * OpenCode's runtime overlay (`OPENCODE_CONFIG_CONTENT`): the turn's own permission rules.
 * On Autopilot or with Never ask (with `--auto`) a design turn has no command list, so nothing
 * outside it is refused; the limits and the file denies hold at every level.
 */
export function openCodeConfig(options: TurnOptions): string {
  const { contained = false, work = 'loop', folder = process.cwd(), root = folder } = options;
  const verification = verificationCommands(root, options);
  const files = openCodeLimitFiles(folder);
  const commands = claudeRules(work, folder)
    .filter((rule) => rule.startsWith('Bash('))
    .flatMap((rule) => {
      const command = rule.slice(5, -1);
      return command.endsWith(':*')
        ? [command.slice(0, -2), command.replace(/:\*$/, ' *')]
        : [command];
    });
  const listed = verifiesProduct(options) && options.level !== 'auto' && !options.neverAsk;
  const noCommit = designAutopilot({
    work,
    level: options.level ?? 'auto',
    ...(options.neverAsk ? { neverAsk: true } : {}),
  });
  const comments = { [openCodeWildcard('.ape/comments/')]: 'deny' };
  return JSON.stringify({
    ...(contained ? { mcp: { ape: { enabled: false } } } : {}),
    permission: {
      // The last matching rule wins, so the limits come after the list.
      bash: {
        ...(listed
          ? {
              '*': 'deny',
              ...Object.fromEntries(
                [...commands, ...verification].map((command) => [command, 'allow']),
              ),
            }
          : {}),
        ...LIMIT_SHELL,
        ...(noCommit ? OPENCODE_NO_COMMIT : {}),
      },
      read: { ...comments, ...files },
      edit: {
        ...comments,
        [openCodeWildcard('plan/agents.md')]: 'deny',
        [openCodeWildcard('plan/places.json')]: 'deny',
        ...Object.fromEntries(holdFiles.map((path) => [openCodeWildcard(path), 'deny'])),
        ...Object.fromEntries(
          turnWriteDenials(work).map((path) => [openCodeWildcard(`${path}/`), 'deny']),
        ),
        ...files,
      },
      webfetch: 'deny',
      // The person sends a report from the studio's sheet, never the agent (C10).
      ape_report_draft: 'deny',
      ape_report_send: 'deny',
    },
  });
}
