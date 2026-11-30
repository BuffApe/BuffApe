// Test a created product's views against packed JavaScript on ordinary changes (docs/TESTING.md).
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { packageManifests, repo, run } from './stranger-helpers.mjs';

const NAME = 'template-check';
const install = (product) =>
  run(
    'pnpm install --prefer-offline --no-frozen-lockfile --strict-peer-dependencies=true',
    product,
  );
// Adding an extension here installs it from the packed files too, and the overrides rewrite its
// peer ranges to those files, which pnpm then reports as unmet at the same version. Its peers are
// checked strictly against a real registry by scripts/stranger.mjs.
const installAdded = (product) =>
  run('pnpm install --prefer-offline --no-frozen-lockfile', product);

function scratchFolder() {
  const temp = realpathSync.native(tmpdir());
  const inside = relative(realpathSync.native(repo), temp);
  if (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))
    throw new Error('The template gate needs a temporary directory outside the repository.');
  return mkdtempSync(join(temp, 'buffcore-template-'));
}

function packPackages(work) {
  const overrides = {};
  const env = { ...process.env, BUFFCORE_TEMPLATE_PACK_DIR: work };
  const dest =
    process.platform === 'win32' ? '%BUFFCORE_TEMPLATE_PACK_DIR%' : '$BUFFCORE_TEMPLATE_PACK_DIR';
  for (const { file, text } of packageManifests()) {
    const { name, version } = JSON.parse(text);
    if (!name.startsWith('@buffcore/')) continue;
    run(`pnpm pack --pack-destination "${dest}"`, dirname(file), env, 'pipe');
    const archive = `${name.slice(1).replace('/', '-')}-${version}.tgz`;
    overrides[name] = `file:../${archive}`;
  }
  return overrides;
}

async function createProduct(work, overrides) {
  const { copyProject } = await import('../packages/cli/src/commands/create.ts');
  // The template only needs port numbers. Scaffold it without probing ports or writing a registry.
  const { target } = await copyProject(NAME, { block: '58', cwd: work }, async () => true);
  const file = join(target, 'package.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  manifest.pnpm ??= {};
  manifest.pnpm.overrides = { ...manifest.pnpm.overrides, ...overrides };
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  return target;
}

async function addPayments(product) {
  const cli = (path) =>
    import(pathToFileURL(join(product, 'node_modules/@buffcore/cli/dist', path)).href);
  const { add } = await cli('commands/extension/add.js');
  const { realSteps } = await cli('commands/extension/steps.js');
  const { BUFFCORE_RELEASE } = await cli('version.js');
  // Use the same add path as stranger, with the installs going through our overrides.
  await add(
    `@buffcore/payments@${BUFFCORE_RELEASE}`,
    { yes: true },
    {
      ...realSteps,
      install: installAdded,
      migrate: async () => {}, // The view suites never open a database.
    },
    product,
  );
}

export function testSurface(product, surface) {
  const cwd = join(product, surface);
  const reportFile = '.template-test-results.json';
  const report = join(cwd, reportFile);
  let failure;
  try {
    run(`pnpm run test --reporter=json --outputFile=${reportFile}`, cwd, process.env, 'pipe');
  } catch (error) {
    failure = error;
  }
  if (!existsSync(report)) throw new Error(`${surface}\n${failure?.message ?? 'No Vitest report'}`);

  const results = JSON.parse(readFileSync(report, 'utf8'));
  const files = results.testResults;
  const failed = files.filter((result) => result.status === 'failed');
  const n = new Intl.NumberFormat();
  console.log(
    `${surface}: ${n.format(results.numPassedTests)} passed, ${n.format(results.numFailedTests)} failed ` +
      `(${n.format(files.length)} files, ${n.format(failed.length)} failed)`,
  );
  if (failure) {
    const [file] = failed;
    if (!file) throw failure;
    const test = file.assertionResults.find((result) => result.status === 'failed');
    const message = (test?.failureMessages[0] || file.message || failure.message).split('\n')[0];
    throw new Error(`${relative(product, file.name).replaceAll(sep, '/')} — ${message}`);
  }
}

async function main() {
  const work = scratchFolder();
  // Let the interrupted child return so the scratch folder can be cleaned up.
  process.on('SIGINT', () => {});
  try {
    run('pnpm build --filter "./packages/*" --concurrency=2', repo);
    const overrides = packPackages(work);
    for (const key of Object.keys(process.env)) {
      if (/^(APE_|DATABASE_URL$|REDIS_URL$)/i.test(key)) delete process.env[key];
    }
    const product = await createProduct(work, overrides);
    install(product);
    await addPayments(product);
    testSurface(product, 'apps/app');
    testSurface(product, 'apps/admin');
  } finally {
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      const message = error.message.split(/\r?\n/, 1)[0];
      console.warn(`Warning: could not remove template scratch directory ${work}: ${message}`);
    }
  }
}

if (import.meta.main) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
