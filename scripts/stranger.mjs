// The stranger test (docs/RELEASES_AND_UPGRADES.md): BuffCore as someone without this repository
// gets it. Builds every package and publishes it to the registry given as a unique prerelease
// (X.Y.Z-stranger.<UTC time>, under the dist-tag `stranger`); then, in an empty folder, makes a
// product with the published CLI and installs, builds, type-checks, lints, checks its strings,
// migrates and tests it.
//
//   node scripts/stranger.mjs <registry URL> [token file]
//
// CI runs it against a throwaway Verdaccio, a person against any registry. The token goes from its
// file into an npm config file in a temporary folder outside the repository, deleted at the end;
// it is never printed. The package.json files it stamps are restored as they were (never with
// git). Nothing is deleted from the registry.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packageManifests, repo, run, stamped } from './stranger-helpers.mjs';

const [registryArg, tokenFile] = process.argv.slice(2);
if (!registryArg) {
  console.error('Usage: node scripts/stranger.mjs <registry URL> [token file]');
  process.exit(2);
}
const registry = registryArg.endsWith('/') ? registryArg : `${registryArg}/`;
const token = tokenFile ? readFileSync(tokenFile, 'utf8').trim() : '';
const temp = realpathSync.native(tmpdir());
/** The product's name and port block (5800–5899): ports no BuffCore checkout uses. */
const NAME = 'stranger';
const BLOCK = '58';

const manifests = packageManifests();
const base = JSON.parse(manifests[0].text).version.replace(/-.*/, '');
const version = `${base}-stranger.${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
const restore = () => {
  for (const { file, text } of manifests) writeFileSync(file, text);
};

/** A stranger's environment: no BuffCore settings or npm configuration from this shell. */
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !/^(APE_|npm_config_|DATABASE_URL$|REDIS_URL$)/i.test(key),
  ),
);
const npm = mkdtempSync(join(temp, 'stranger-npm-'));
env.NPM_CONFIG_USERCONFIG = join(npm, '.npmrc');
// npm publishes nothing without a token; a registry open to anyone (the throwaway Verdaccio)
// takes any token and treats it as no one.
const auth = `${registry.replace(/^https?:/, '')}:_authToken=${token || 'anonymous'}`;
// Every package goes to the registry given, the unscoped `create-buffcore` too: never npm's default.
writeFileSync(
  env.NPM_CONFIG_USERCONFIG,
  `registry=${registry}\n@buffcore:registry=${registry}\n${auth}\n`,
  {
    mode: 0o600,
  },
);

// Ctrl+C stops the step running; the clean-up below still runs.
process.on('SIGINT', () => {});
const work = mkdtempSync(join(temp, 'stranger-'));
const product = join(work, NAME);
const started = Date.now();
let passed = false;
try {
  console.log(`Stranger test: BuffCore ${version} through ${registry}`);
  run('pnpm build', repo, process.env);
  for (const { file, text } of manifests) writeFileSync(file, stamped(text, version));
  run(
    'pnpm -r --filter "./packages/*" publish --no-git-checks --access public --tag stranger',
    repo,
    env,
  );
  restore();
  // The version check reads `highlights` from the registry's manifest: the publish must keep it.
  const published = await (await fetch(`${registry}@buffcore%2fcli/${version}`)).json();
  if (!Array.isArray(published.highlights))
    throw new Error(`${registry} dropped @buffcore/cli's highlights from ${version}'s manifest`);
  run(`pnpm dlx @buffcore/cli@${version} create ${NAME} --block ${BLOCK}`, work, env);
  run('pnpm install --no-frozen-lockfile --strict-peer-dependencies=true', product, env);
  run('pnpm services:up', product, env);
  run('pnpm ape migrate', product, env);
  run(`pnpm ape add @buffcore/payments@${version} --yes`, product, env);
  run('pnpm build', product, env);
  run('pnpm typecheck', product, env);
  run('pnpm lint', product, env);
  run('pnpm ape i18n check', product, env);
  run('pnpm test', product, env);
  passed = true;
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : error}`);
} finally {
  restore();
  rmSync(npm, { recursive: true, force: true });
  if (existsSync(join(product, 'infra'))) {
    spawnSync('docker compose -f infra/docker/compose.yml down -v', {
      cwd: product,
      stdio: 'inherit',
      shell: true,
    });
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  if (passed) {
    rmSync(work, { recursive: true, force: true });
    console.log(`\nStranger test passed in ${seconds} s: ${version} from ${registry}`);
  } else {
    console.error(`Stranger test failed after ${seconds} s; the product is in ${product}`);
    process.exitCode = 1;
  }
}
