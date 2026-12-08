// `ape lint`: the repository's six checks in one process, in `pnpm lint`'s order. Each check is
// imported only when it runs, so `ape lint` loads what the six need and nothing else.

/** One check: its command, as a person would run it alone, and how to run it here. */
export interface LintCheck {
  name: string;
  run: () => Promise<void> | void;
}

/** The checks `ape lint` runs, each calling the function its own command calls. */
export const LINT_CHECKS: readonly LintCheck[] = [
  { name: 'ape size', run: async () => (await import('./size.ts')).size() },
  { name: 'ape design check', run: async () => (await import('./design/check.ts')).check({}) },
  {
    name: 'ape check boundaries',
    run: async () => (await import('./check-boundaries.ts')).checkBoundaries(),
  },
  {
    name: 'ape check secrets',
    run: async () => (await import('./check-secrets.ts')).checkSecrets(),
  },
  { name: 'ape check skills', run: async () => (await import('./check-skills.ts')).checkSkills() },
  { name: 'ape agents check', run: async () => (await import('./agents/index.ts')).agentsCheck() },
];

/** The exit code a check gives alone: what it set, or for a thrown error what `ape` sets. */
async function runOne(check: LintCheck): Promise<number> {
  process.exitCode = undefined;
  try {
    await check.run();
    return Number(process.exitCode ?? 0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return error instanceof Error && 'exitCode' in error && error.exitCode === 2 ? 2 : 1;
  }
}

/**
 * Run every check, even after one fails, so a person sees every problem at once. Exits with the
 * first failing check's code, else 0.
 */
export async function lint(checks: readonly LintCheck[] = LINT_CHECKS): Promise<number> {
  let first = 0;
  for (const check of checks) {
    const code = await runOne(check);
    if (code !== 0 && first === 0) first = code;
  }
  process.exitCode = first;
  return first;
}
