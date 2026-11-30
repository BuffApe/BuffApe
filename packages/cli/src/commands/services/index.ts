// `ape services [--json]` and `ape services up`: what the product runs, with sizes and totals per
// environment, and the Docker services with the product's containers, as `ape dev` starts them
// (CI's step). The declaration is `processes` in `buffcore.config.ts` (FEATURES.md).
import type { Command } from 'commander';
import { findRoot, loadEnvFile, loadProduct } from '../../project.ts';
import { servicesUp } from '../dev.ts';
import { printJson } from '../json.ts';
import { containersOf } from './compose.ts';
import { serviceLines, servicesOf } from './list.ts';

/** `ape services`: words for people, `--json` for tools (0 listed, 2 could not run). */
export async function services(options: { json?: boolean }): Promise<void> {
  const load = async () => servicesOf(await loadProduct(findRoot()));
  if (options.json) return printJson(async () => ({ ok: true, ...(await load()) }));
  for (const line of serviceLines(await load())) console.log(line);
}

/**
 * `ape services up`: the Docker services and the containers, each waited for until healthy, with
 * `.env` read as `ape dev` reads it (its ports, `APE_DEV_SERVICES`).
 */
export async function up(): Promise<void> {
  const root = findRoot();
  loadEnvFile(root);
  const product = await loadProduct(root);
  if (!(await servicesUp(root, product))) return;
  const count = containersOf(product.processes).length;
  console.log(
    count
      ? `The Docker services and ${count} ${count === 1 ? 'container' : 'containers'} are running.`
      : 'The Docker services are running.',
  );
}

/** `ape services [--json]` and `ape services up` on the CLI's program. */
export function addServicesCommand(program: Command): void {
  const command = program
    .command('services')
    .description(
      'Every process the product runs (Node processes and containers) with its size and count, and the totals per environment',
    )
    .option('--json', 'as JSON, for tools; exit 0 listed, 2 could not run')
    .action((options: { json?: boolean }) => services(options));
  command
    .command('up')
    .description(
      "Start the Docker services and the product's containers, as ape dev does, and wait until each is healthy (CI)",
    )
    .action(up);
}
