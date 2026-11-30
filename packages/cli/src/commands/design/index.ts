// `ape design`: the product's design system in `design/` (THEMING_AND_UI.md).
import type { Command } from 'commander';
import { check } from './check.ts';
import { diff } from './diff.ts';

/** `ape design check` and `ape design diff` on the CLI's program. */
export function addDesignCommand(program: Command): void {
  const design = program
    .command('design')
    .description(
      'The design system in design/: its contract (DESIGN.md, manifest.json), its theme, its components and their showcase',
    );
  design
    .command('check')
    .description(
      'Read the screens, design/components/ and the design contract: its required sections and manifest, no raw colors, fonts or sizes, only design-system components, a showcase scene for each component',
    )
    .option('--json', 'the result as JSON; exit 0 ok, 1 a problem found, 2 could not run')
    .action((flags: { json?: boolean }) => check(flags));
  design
    .command('diff')
    .description(
      "The tokens and components changed since a commit's snapshot (its design.json), and the scenes they reach",
    )
    .requiredOption('--against <commit>', 'the commit to compare with (a hash, branch or tag)')
    .option('--json', 'the result as JSON; exit 0 ok, 2 could not run')
    .action((flags: { against: string; json?: boolean }) => diff(flags));
}
