import { spawnSync } from 'node:child_process';
import { createI18n } from '@buffcore/i18n';
import { mergedTrailerResult } from '../change-trailers.ts';
import { en } from './deploy-chain.en.ts';
import { DeployRefused } from './deploy-result.ts';
import type { ServerState } from './deploy-script.ts';
import { pnpmVerify, verifyBeforeShip } from './deploy-verify.ts';
import { declaredPages } from './pages.ts';

const es: typeof en = {
  'deploy.chain.unknown':
    'El commit desplegado {commit} no está en este clon: se comprueban los trailers como un primer despliegue (sin historial); la comprobación completa se ejecuta igualmente.',
  'deploy.chain.trailers': 'Despliegue rechazado: falló la comprobación de trailers. {detail}',
  'deploy.chain.lint': 'Despliegue rechazado: pnpm lint falló. No se compiló ni envió nada.',
  'deploy.chain.base':
    'Despliegue rechazado: la imagen en ejecución no tiene un commit desplegado válido desde el que comprobar.',
  'deploy.chain.pages': 'Despliegue rechazado: {detail} No se compiló ni envió nada.',
};
const t = createI18n({ catalogs: [{ en, es }] }).forLocale('en');

function lint(root: string, json: boolean): number | null {
  return spawnSync('pnpm lint', {
    cwd: root,
    shell: true,
    stdio: ['ignore', json ? process.stderr : 'inherit', 'inherit'],
  }).status;
}

/** Only a validated release prefix reaches git; old images already expose APE_RELEASE. */
function deployedCommit(workspace: string, release: string, log: (line: string) => void) {
  const run = spawnSync('git', ['rev-parse', '--verify', `${release}^{commit}`], {
    cwd: workspace,
    encoding: 'utf8',
  });
  const sha = run.stdout?.trim();
  if (run.status === 0 && /^[a-f0-9]{40}$/.test(sha ?? '')) return sha;
  log(t('deploy.chain.unknown', { commit: release }));
  return undefined;
}

/**
 * The build-and-send path checks trailers since this server's release and the page door's paths
 * against the product's admin screens (`declaredPages`, as setup checks them before writing the
 * Caddyfile), then runs the product's full check, `pnpm verify` (which lints too), or only its
 * lint when it has no verify script.
 */
export async function checkDeploy(
  root: string,
  workspace: string,
  sha: string,
  state: Pick<ServerState, 'running' | 'commit'>,
  json: boolean,
  runLint = lint,
  log: (line: string) => void = json ? console.error : console.log,
  runVerify = pnpmVerify,
  pages: (root: string) => Promise<unknown> = declaredPages,
): Promise<void> {
  if (
    (state.commit !== undefined && !/^[a-f0-9]{12}$/i.test(state.commit)) ||
    (state.running && !state.commit)
  )
    throw new DeployRefused(t('deploy.chain.base'));
  try {
    if (state.commit) {
      const base = deployedCommit(workspace, state.commit, log);
      if (base) {
        const result = mergedTrailerResult(workspace, `${base}..${sha}`);
        if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
      }
    }
  } catch (error) {
    throw new DeployRefused(
      t('deploy.chain.trailers', {
        detail: error instanceof Error ? error.message : String(error),
      }),
    );
  }
  try {
    await pages(root);
  } catch (error) {
    throw new DeployRefused(
      t('deploy.chain.pages', {
        detail: error instanceof Error ? error.message : String(error),
      }),
    );
  }
  if (await verifyBeforeShip(root, json, log, runVerify)) return;
  if (runLint(root, json) !== 0) throw new DeployRefused(t('deploy.chain.lint'));
}
