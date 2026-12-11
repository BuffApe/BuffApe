// What a deploy refuses in an image: a coding agent or development tooling. Coding
// agents build in development only; the product's own AI runs through the `ai` module. So the
// Claude Agent SDK, which carries Claude Code's binary as the engine of the `claude-agent` runtime
// (offering it no built-in tool), is the product's and passes; Claude Code's own package does not.
import { AGENT_TABLE, type AgentTableRow } from '@buffcore/contracts/workbench';

const ROWS: readonly AgentTableRow[] = AGENT_TABLE;

/**
 * Coding agents' packages, found anywhere in the image (npm's global folder, pnpm's store): every
 * agent table row's npm package, so a new row is refused here with no edit.
 */
export const AGENT_PACKAGES = [
  ...new Set(ROWS.flatMap((row) => (row.package ? [row.package] : []))),
];

/** Development tools that fetch or change code (git, package managers) or check it (tests, types, lint). */
const TOOL_COMMANDS = [
  'git',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'corepack',
  'tsc',
  'vitest',
  'biome',
  'playwright',
];

/** Agent commands kept refused that no table row names: Cursor's own CLI (host, 9 Dec). */
const EXTRA_AGENT_COMMANDS = ['cursor-agent'];

/**
 * Commands no running product needs, on the image's PATH: every agent table row's command, the
 * extra agent names, and the development tools.
 */
export const DEV_COMMANDS = [
  ...new Set([...ROWS.map((row) => row.bin), ...EXTRA_AGENT_COMMANDS, ...TOOL_COMMANDS]),
];

/**
 * A shell command, run inside the image with no network, that prints what the image holds of
 * either list, one name a line; nothing when it holds none.
 * shortcut: a tool copied in under another name, off the PATH, passes; it catches the usual installs.
 */
export function imageCheckScript(): string {
  const paths = AGENT_PACKAGES.map((p) => `-path '*/node_modules/${p}'`).join(' -o ');
  const commands = `for c in ${DEV_COMMANDS.join(' ')}; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done`;
  return `${commands}; find / -xdev -type d \\( ${paths} \\) -prune 2>/dev/null | sed 's|.*/node_modules/||' | sort -u`;
}

/**
 * The deploy script's step, before anything changes: the image runs the check, a refusal names
 * what it found, and an image the check could not run in fails (never passes unchecked).
 */
export function imageCheckStep(exits: { refused: number; failed: number }): string {
  const script = imageCheckScript().replaceAll("'", "'\\''");
  return `# No coding agent or development tooling in the image.
if ! found=$(docker run --rm --network none --user root --entrypoint sh "$new" -c '${script}' </dev/null); then
  echo "The image could not be checked for coding agents and development tooling: nothing was changed." >&2
  untag_new
  exit ${exits.failed}
fi
if [ -n "$found" ]; then
  echo "The image holds a coding agent or development tooling: $(echo $found) - a staging or production image never does. Nothing was changed." >&2
  untag_new
  exit ${exits.refused}
fi
`;
}
