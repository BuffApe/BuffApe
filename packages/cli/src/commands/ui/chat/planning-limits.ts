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
