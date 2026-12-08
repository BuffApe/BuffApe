// The ship's full check: `ape deploy` runs the product's `pnpm verify` on the commit it ships
// (deploy already refuses uncommitted changes), in the product's root, before building anything.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { turboTasks } from '../change-merge-turbo.ts';
import { DeployRefused } from './deploy-result.ts';
import { en } from './deploy-verify.en.ts';
import { es } from './deploy-verify.es.ts';

const t = createI18n({ catalogs: [{ en, es }] }).forLocale('en');

/** Only the end of a long run is kept: turbo's summary, which names the failed tasks, is last. */
const KEEP = 1_000_000;

/** Runs `pnpm verify` in the product's root; answers its exit code and its output. */
export type VerifyRun = (
  root: string,
  json: boolean,
) => Promise<{ code: number | null; output: string }>;

/** The real run: the output shows as it comes (on stderr for JSON callers) and is kept to read. */
export const pnpmVerify: VerifyRun = (root, json) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn('pnpm run verify', {
      cwd: root,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const keep = (target: NodeJS.WriteStream) => (chunk: Buffer) => {
      target.write(chunk);
      output = (output + chunk.toString('utf8')).slice(-KEEP);
    };
    child.stdout.on('data', keep(json ? process.stderr : process.stdout));
    child.stderr.on('data', keep(process.stderr));
    child.on('error', () => resolve({ code: null, output }));
    child.on('close', (code) => resolve({ code, output }));
  });

function hasVerify(root: string): boolean {
  try {
    const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    return typeof scripts?.verify === 'string';
  } catch {
    return false;
  }
}

/**
 * Refuses the ship when the full check fails, naming the failing tasks turbo names. Answers
 * whether it ran: a product without a verify script is said and goes on.
 */
export async function verifyBeforeShip(
  root: string,
  json: boolean,
  log: (line: string) => void,
  run: VerifyRun = pnpmVerify,
): Promise<boolean> {
  if (!hasVerify(root)) {
    log(t('deploy.verify.none'));
    return false;
  }
  log(t('deploy.verify.start'));
  const { code, output } = await run(root, json);
  if (code === 0) return true;
  const tasks = turboTasks(output);
  throw new DeployRefused(
    tasks.length
      ? t('deploy.verify.tasks', { tasks: tasks.join(', ') })
      : t('deploy.verify.failed', { code: String(code ?? 'none') }),
  );
}
