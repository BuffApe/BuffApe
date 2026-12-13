/** The commands the limits refuse, as their common prefixes; OpenCode's rules use them too. */
export const LIMIT_COMMANDS = [
  'git push',
  'curl',
  'wget',
  'iwr',
  'irm',
  'Invoke-WebRequest',
  'Invoke-RestMethod',
  'Start-BitsTransfer',
  'ape deploy',
  'ape server deploy',
  'pnpm ape deploy',
  'pnpm ape server deploy',
  'npx ape deploy',
  'npx ape server deploy',
  // The person answers these in the studio (C10); `ape usage off` stays open.
  ...[
    'ape',
    'pnpm ape',
    'pnpm -s ape',
    'pnpm exec ape',
    'npx ape',
    'npx -y ape',
    'npm exec ape',
    'node *ape.mjs',
    'npx @buffcore/cli',
    'npx -y @buffcore/cli',
    'pnpm dlx @buffcore/cli',
  ].flatMap((start) =>
    ['usage on', 'letter', 'report send'].map((command) => `${start} ${command}`),
  ),
  'npm publish',
  // npm resolves a shortened command name: from `npm pu`, it can only mean `npm publish`.
  'npm pu',
  'npm pub',
  'npm publ',
  'npm publi',
  'npm publis',
  'pnpm publish',
  'yarn publish',
  'yarn npm publish',
  'bun publish',
  'lerna publish',
  'changeset publish',
  'npx lerna publish',
  'npx changeset publish',
  'pnpm lerna publish',
  'pnpm changeset publish',
  'pnpm exec lerna publish',
  'pnpm exec changeset publish',
  'yarn lerna publish',
  'yarn changeset publish',
  'gh release create',
  'gh release new',
  'gh release upload',
  'gh release edit',
  'gh release delete',
];
/** The production settings files the limits hook refuses (`.env.production`, `.env.prod`, `.env.staging`). */
export const PRODUCTION_FILES = ['.env.prod*', '.env.staging*'];

/**
 * The limits as Claude deny rules, for planning turns below Autopilot. Those run `dontAsk` with
 * every hook off, the limits hook included, so `dontAsk` refuses everything outside their two
 * commands; these rules hold the limits against a person's own allow rules too. Deny rules hold
 * in every mode. Autopilot's planning turns run the limits hook instead, which sends a download
 * to the person's card, so they get none of these.
 */
export const PLANNING_LIMITS = [
  ...LIMIT_COMMANDS.flatMap((command) => [`Bash(${command}:*)`, `PowerShell(${command}:*)`]),
  ...PRODUCTION_FILES.flatMap((file) => [`Read(//**/${file})`, `Edit(//**/${file})`]),
  'WebFetch',
];

/**
 * OpenCode's text patterns for a design or planning turn that asks nobody, which makes no commit
 * (opencode-config.ts): git's commit and branch-moving words, right after `git` or after its
 * options (`git --no-pager commit`, `git -C x commit`); git run with settings made for the call
 * or an alias or include written to its settings; and a command naming the agents file.
 */
export function noCommitPatterns(commits: readonly string[]): string[] {
  const moves = [
    ...commits,
    'stash',
    'reset',
    'branch -f',
    'branch -M',
    'branch -C',
    'branch --force',
    'checkout -B',
    'switch -C',
    'switch --force-create',
  ];
  return [
    ...moves.flatMap((word) => [
      `git ${word}`,
      `git ${word} *`,
      `git -* ${word}`,
      `git -* ${word} *`,
    ]),
    'git -c *',
    'git config *alias.*',
    'git config *include*',
    '*plan/agents.md*',
    '*planagents.md*',
  ];
}
/** Listing and showing the stash only read, so they run where the stash is denied. */
export const STASH_READS = [
  'git stash list',
  'git stash list *',
  'git stash show',
  'git stash show *',
];
