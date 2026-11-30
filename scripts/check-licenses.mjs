// `pnpm check:licenses` lists the licenses of what the published @buffcore/* packages install
// (production dependencies only, as installed on this platform: run it on Linux too, for the
// platform packages a server installs) and fails on a license outside the allowlist. A license
// that isn't permissive passes only as a named exception, with its reason.
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const PERMISSIVE = new Set([
  ...['MIT', 'MIT-0', 'ISC', 'Apache-2.0', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause'],
  ...['BlueOak-1.0.0', 'Unlicense', 'CC0-1.0', 'Python-2.0', 'Zlib', 'BSL-1.0'],
]);

/** Not permissive, accepted for these packages only. */
const EXCEPTIONS = [
  {
    license: 'MPL-2.0',
    packages: /^lightningcss(-.+)?$/,
    reason:
      "Vite's CSS tool, used unmodified; MPL is per file and asks only for changed files' source",
  },
];

/** An SPDX expression passes when one of its alternatives is all permissive; mixed AND/OR doesn't. */
function permissive(license) {
  const expr = license.replace(/[()]/g, '');
  if (expr.includes(' AND ') && expr.includes(' OR ')) return false;
  if (expr.includes(' OR ')) return expr.split(' OR ').some((id) => PERMISSIVE.has(id));
  return expr.split(' AND ').every((id) => PERMISSIVE.has(id));
}

const published = readdirSync('packages')
  .map((dir) => `packages/${dir}/package.json`)
  .filter((file) => existsSync(file))
  .map((file) => JSON.parse(readFileSync(file, 'utf8')))
  .filter((pkg) => !pkg.private);
const filters = published.map((pkg) => `--filter ${pkg.name}`).join(' ');
const json = execSync(`pnpm ${filters} licenses list --prod --json`, {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});

const failures = [];
for (const [license, deps] of Object.entries(JSON.parse(json))) {
  const names = deps.map((d) => `${d.name}@${d.versions.join(',')}`);
  if (permissive(license)) {
    console.log(`${license}: ${deps.length}`);
    continue;
  }
  for (const [i, dep] of deps.entries()) {
    const exception = EXCEPTIONS.find((e) => e.license === license && e.packages.test(dep.name));
    if (exception) console.log(`${license}: ${names[i]} (exception: ${exception.reason})`);
    else failures.push(`${license}: ${names[i]}`);
  }
}
if (failures.length > 0) {
  console.error(`\nNot on the allowlist (scripts/check-licenses.mjs):\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `\nLicenses OK: production dependencies of ${published.length} packages on ${process.platform}.`,
);
