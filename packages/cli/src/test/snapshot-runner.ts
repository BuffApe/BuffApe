import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, dirname, resolve } from 'node:path';
import type { CommandSpec } from '../commands/ui/commands.ts';
import { Runner } from '../commands/ui/runner.ts';

const gitExec = execFileSync('git', ['--exec-path'], {
  env: {},
  encoding: 'utf8',
  windowsHide: true,
}).trim();

/** Required execution plumbing and fixture settings only; never copy the runner's environment. */
export function snapshotEnvironment(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const windows = process.platform === 'win32';
  const system = 'C:\\Windows';
  const paths = windows
    ? [
        resolve(gitExec, '../../..', 'cmd'),
        `${system}\\System32`,
        `${system}\\System32\\WindowsPowerShell\\v1.0`,
      ]
    : ['/usr/local/bin', '/usr/bin', '/bin'];
  return {
    PATH: [dirname(process.execPath), ...paths].join(delimiter),
    ...(windows
      ? {
          SystemRoot: system,
          WINDIR: system,
          COMSPEC: `${system}\\System32\\cmd.exe`,
          PATHEXT: '.COM;.EXE;.BAT;.CMD',
        }
      : {}),
    TEMP: tmpdir(),
    TMP: tmpdir(),
    TMPDIR: tmpdir(),
    LANG: 'en',
    LC_ALL: 'en',
    APE_ENV: 'test',
    APE_AI_MODE: 'fixture',
    GIT_CONFIG_GLOBAL: windows ? 'NUL' : '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    ...extra,
  };
}

/** Exercise the real Runner with an explicit child environment, including its real redactor. */
export class SnapshotRunner extends Runner {
  override run(id: string, spec: CommandSpec, onEnd?: () => void, signal?: AbortSignal): boolean {
    return super.run(
      id,
      { ...spec, environment: snapshotEnvironment(spec.environment) },
      onEnd,
      signal,
    );
  }
}
