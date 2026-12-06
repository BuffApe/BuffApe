import type { Command } from 'commander';
import { checkBoundaries } from './check-boundaries.ts';
import { checkPlaces } from './check-places.ts';
import { checkPublic } from './check-public.ts';
import { checkSecrets } from './check-secrets.ts';
import { checkSkills, t as skillsT } from './check-skills.ts';
import { checkCompatible, t } from './compatible.ts';
import { t as placesT } from './extension/places-messages.ts';

/** `ape check …`: checks on the repository, each part of `pnpm lint`. */
export function addCheckCommand(program: Command): void {
  const check = program.command('check').description('Checks on the repository');
  check
    .command('places')
    .description(placesT('places.check'))
    .action(() => checkPlaces());
  check
    .command('compatible [dir]')
    .description(t('compatible.command'))
    .option('--json', t('compatible.json'))
    .action((dir: string | undefined, options: { json?: boolean }) =>
      checkCompatible(dir, options),
    );
  check
    .command('public')
    .description(
      'Fail on what must not be in a public tree: private addresses, secrets, sibling links',
    )
    .action(() => checkPublic());
  check
    .command('secrets')
    .description(
      "Fail on a secret in the repository's files: key blocks, live keys, passwords in URLs, secret files by name (secrets-allow.txt lists public values)",
    )
    .action(() => checkSecrets());
  check
    .command('boundaries')
    .description(
      "Fail on a module reaching past another's public entry: its files, entities or tables",
    )
    .action(() => checkBoundaries());
  check
    .command('skills')
    .description(skillsT('skills.command'))
    .action(() => checkSkills());
}
