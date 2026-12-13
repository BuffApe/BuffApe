/**
 * The agent's environment, built from the bridge's own through a short allowlist (the program
 * path, home and profile folders, temp and system folders, locale, certificates and proxies),
 * then the agent's own key variables when set, its fixed variables, and two quiet settings.
 * Nothing else passes: never the studio's whole environment. Plain Node only.
 */

import { AGENT_TURN } from '../../../agent-turn.ts';
import type { AcpSpec } from './spec.ts';

const NAMES = [
  'PATH',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'TEMP',
  'TMP',
  'TMPDIR',
  'SystemRoot',
  'SystemDrive',
  'windir',
  'ComSpec',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'LANG',
  'TZ',
  'TERM',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'NODE_EXTRA_CA_CERTS',
];
const PREFIXES = ['XDG_', 'LC_'];
/** Proxies pass in either case on every system. */
const PROXIES = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'];
const QUIET = { NPM_CONFIG_LOGLEVEL: 'error', NODE_NO_WARNINGS: '1' };

export function agentEnvironment(
  own: NodeJS.ProcessEnv,
  spec: Pick<AcpSpec, 'keys' | 'env'>,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const fold = (name: string) => (platform === 'win32' ? name.toUpperCase() : name);
  const names = new Set(NAMES.map(fold));
  const prefixes = PREFIXES.map(fold);
  const proxies = new Set(PROXIES);
  const keys = new Set(spec.keys.map(fold));
  const allowed = (name: string) =>
    names.has(fold(name)) ||
    prefixes.some((prefix) => fold(name).startsWith(prefix)) ||
    proxies.has(name.toUpperCase()) ||
    keys.has(fold(name));

  const env: Record<string, string> = {};
  const set = (name: string, value: string) => {
    // One spelling per name where names ignore case.
    for (const known of Object.keys(env)) if (fold(known) === fold(name)) delete env[known];
    env[name] = value;
  };
  for (const [name, value] of Object.entries(own))
    if (typeof value === 'string' && allowed(name)) set(name, value);
  for (const [name, value] of Object.entries(spec.env)) set(name, value);
  for (const [name, value] of Object.entries(QUIET)) set(name, value);
  // The studio's agent-turn marker, as every other agent's turn has it (consent-guard.ts).
  set(AGENT_TURN, '1');
  return env;
}

/** The values to keep out of the record: the agent's keys as passed, and its fixed variables. */
export function secretValues(
  env: Record<string, string>,
  spec: Pick<AcpSpec, 'keys' | 'env'>,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const fold = (name: string) => (platform === 'win32' ? name.toUpperCase() : name);
  const keys = new Set(spec.keys.map(fold));
  const values = Object.entries(env).flatMap(([name, value]) =>
    keys.has(fold(name)) ? [value] : [],
  );
  return [...values, ...Object.values(spec.env)].filter((value) => value.length >= 8);
}
