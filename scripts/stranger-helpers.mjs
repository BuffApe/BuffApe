import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const repo = resolve(import.meta.dirname, '..');

/** Every workspace package's package.json, with its current text. */
export function packageManifests() {
  return readdirSync(join(repo, 'packages'))
    .map((dir) => join(repo, 'packages', dir, 'package.json'))
    .filter((file) => existsSync(file))
    .map((file) => ({ file, text: readFileSync(file, 'utf8') }));
}

/** A package.json's text stamped with a prerelease version; every other field, `highlights` too, kept. */
export const stamped = (text, version) =>
  `${JSON.stringify({ ...JSON.parse(text), version }, null, 2)}
`;

/** Show command output by default, or keep it for the error when capturing it. */
export function run(command, cwd, env, stdio = 'inherit') {
  console.log(`\n> ${command}`);
  const { status, stdout, stderr } = spawnSync(command, {
    cwd,
    env,
    stdio,
    shell: true,
    encoding: 'utf8',
  });
  if (status !== 0) {
    const problem = `Failed (${status ?? 'stopped'}): ${command}`;
    throw new Error([problem, stdout?.trim(), stderr?.trim()].filter(Boolean).join('\n'));
  }
}
