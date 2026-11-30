// `pnpm lint` checks what each package publishes (docs/RELEASES_AND_UPGRADES.md): one version for
// all; `files` lists every file a published export names; `publishConfig.exports` is
// `exports` with each `./src/….ts(x)` as `./dist/….js` (its types beside it); `files` lists each
// `bin`; each says what it is (`description`); each is Apache-2.0 and ships `LICENSE`,
// `NOTICE` and a README, names its repository, homepage, issue tracker and author, and publishes
// with public access, never to a registry of its own. In the repository, packages keep exporting
// their source.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const mirror = (target) =>
  typeof target === 'string'
    ? target.replace(/^\.\/src\/(.+)\.tsx?$/, './dist/$1.js')
    : Object.fromEntries(Object.entries(target).map(([key, value]) => [key, mirror(value)]));
const targets = (exports) =>
  typeof exports === 'string' ? [exports] : Object.values(exports).flatMap(targets);

const REPOSITORY = 'git+https://github.com/buffape/buffape.git';

function problemsOf(pkg, dir) {
  const problems = [];
  if (!pkg.description) problems.push('needs a description');
  if (pkg.license !== 'Apache-2.0') problems.push('license must be Apache-2.0');
  for (const file of ['LICENSE', 'NOTICE', 'README.md'])
    if (!existsSync(`${dir}/${file}`)) problems.push(`needs ${file}`);
  if (pkg.repository?.url !== REPOSITORY || pkg.repository?.directory !== dir)
    problems.push(`repository must be ${REPOSITORY} with directory ${dir}`);
  if (!pkg.homepage) problems.push('needs a homepage');
  if (!pkg.bugs?.url) problems.push('needs bugs.url');
  if (!pkg.author) problems.push('needs an author');
  if (pkg.publishConfig?.access !== 'public') problems.push('publishConfig.access must be public');
  if (pkg.publishConfig?.registry)
    problems.push('publishConfig.registry must be unset: a release names its registry');
  const files = pkg.files ?? [];
  for (const file of ['LICENSE', 'NOTICE'])
    if (!files.includes(file)) problems.push(`files must list ${file}`);
  const published = mirror(pkg.exports ?? {});
  if (JSON.stringify(pkg.publishConfig?.exports) !== JSON.stringify(published))
    problems.push(`publishConfig.exports must be ${JSON.stringify(published)}`);
  for (const target of targets(published)) {
    const listed = files.some((f) => target === `./${f}` || target.startsWith(`./${f}/`));
    if (!listed) problems.push(`files must list ${target.slice(2)}`);
  }
  for (const target of Object.values(pkg.bin ?? {})) {
    const path = target.replace(/^\.\//, '');
    if (!files.some((f) => path === f || path.startsWith(`${f}/`)))
      problems.push(`files must list ${path}, the bin`);
  }
  return problems;
}

const packages = readdirSync('packages')
  .map((name) => `packages/${name}`)
  .filter((dir) => existsSync(`${dir}/package.json`))
  .map((dir) => ({ dir, pkg: JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) }));
const lines = packages.flatMap(({ dir, pkg }) =>
  problemsOf(pkg, dir).map((problem) => `${pkg.name}: ${problem}`),
);
const versions = new Set(packages.map(({ pkg }) => pkg.version));
if (versions.size > 1)
  lines.push(`Every package has one version; found ${[...versions].join(', ')}`);
if (lines.length) {
  console.error(`What the packages publish:\n  ${lines.join('\n  ')}`);
  process.exitCode = 1;
}
