import { homedir } from 'node:os';
import { createI18n } from '@buffcore/i18n';
import type { Command } from 'commander';
import { findRoot, loadProduct } from '../../project.ts';
import { stackDir } from './files.ts';
import { en } from './revoke-intake.en.ts';
import { es } from './revoke-intake.es.ts';
import { SCRIPT_COMMAND } from './script.ts';
import { ssh } from './ssh.ts';

const translator = createI18n({ catalogs: [{ en, es }] });
const t = (key: string, values?: Record<string, unknown>) =>
  translator.t(new Intl.NumberFormat().resolvedOptions().locale, key, values);
const quoted = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/** Override only the one-off service's image with the running API's immutable image ID. */
export function revokeIntakeScript(name: string, extension: string): string {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(t('server.intake.product', { name }));
  if (!/^[a-z][a-z0-9]*$/.test(extension)) throw new Error(t('server.intake.invalid'));
  return `set -eu
cd ${stackDir(name)}
exec 9>.deploy.lock
if ! flock -n 9; then
  printf '%s\\n' ${quoted(t('server.intake.busy', { name }))} >&2
  exit 1
fi
api=$(docker compose ps -q api </dev/null)
if [ -z "$api" ]; then
  printf '%s\\n' ${quoted(t('server.intake.stopped'))} >&2
  exit 1
fi
image=$(docker inspect --format '{{.Image}}' "$api" </dev/null)
override=$(mktemp)
trap 'rm -f "$override"' EXIT
printf 'services:\\n  ape:\\n    image: %s\\n' "$image" >"$override"
docker compose -f compose.yml -f "$override" run --rm -T ape intake revoke ${extension} </dev/null
`;
}

interface RevokeIntakeOptions {
  identity?: string;
}
interface RevokeIntakeDeps {
  root?: string;
  product?: typeof loadProduct;
  remote?: typeof ssh;
  log?: (line: string) => void;
}

export async function serverRevokeIntake(
  extension: string,
  destination: string,
  options: RevokeIntakeOptions = {},
  deps: RevokeIntakeDeps = {},
): Promise<void> {
  if (!destination || destination.startsWith('-') || /\s/.test(destination))
    throw new Error(t('server.intake.invalid'));
  const { name } = await (deps.product ?? loadProduct)(deps.root ?? findRoot());
  const script = revokeIntakeScript(name, extension);
  const identity = options.identity?.replace(/^~(?=$|[\\/])/, homedir());
  (deps.log ?? console.log)(t('server.intake.acting', { extension, destination }));
  await (deps.remote ?? ssh)(destination, identity)(SCRIPT_COMMAND, script);
}

export function addRevokeIntakeCommand(server: Command): void {
  server
    .command('revoke-intake <extension> <destination>')
    .description(t('server.intake.description'))
    .option('-i, --identity <file>', t('server.intake.identity'))
    .action((extension: string, destination: string, options: RevokeIntakeOptions) =>
      serverRevokeIntake(extension, destination, options),
    );
}
