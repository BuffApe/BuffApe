import { type SpawnOptions, spawn } from 'node:child_process';
import { accessSync, constants, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';
import { agentName } from '../../agent-names.ts';
import { AGENT_TURN } from '../../agent-turn.ts';
import { migrationTurnEnv } from '../../migrate-create-protocol.ts';
import { worktreeGitTrust } from '../../worktree-git-trust.ts';
import type { Start } from '../runner.ts';
import { ACP_BRIDGE, acpBridgeArgs, acpBridgeStdio } from './acp-bridge-path.ts';
import { CODEX_EXAMPLES_ENV } from './codex-examples.ts';
import { CODEX_TURN_SHELL, CODEX_WINDOWS_OVERRIDES, codexGitShell } from './codex-overrides.ts';
import { codexFilesystem, codexTrust } from './codex-permissions.ts';
import { AGENT_DEFS } from './defs.ts';
import { shimPermissionArgs } from './permissions.ts';
import { chatError } from './prompt.ts';
import { resolveShim, shellChild } from './shims.ts';
import { guardArgument } from './turn-guard.ts';
import { isOverrideArgument } from './turn-overrides.ts';

/**
 * What pnpm and Node set to reach the product's own code (`NODE_PATH` names its `node_modules`,
 * `NODE_OPTIONS` can require a file, and the run's `npm_*` variables): a turn gets none of them.
 */
const RUN_VARIABLES = new Set(['NODE_PATH', 'NODE_OPTIONS', 'INIT_CWD', 'PNPM_SCRIPT_SRC_DIR']);
const runVariable = (key: string) =>
  RUN_VARIABLES.has(key.toUpperCase()) || key.toUpperCase().startsWith('NPM_');

/** Only the names survive parsing; never retain or report the product's values. */
export function turnEnvironment(source: NodeJS.ProcessEnv, root: string): NodeJS.ProcessEnv {
  let productKeys: string[] = [];
  try {
    productKeys = Object.keys(parseEnv(readFileSync(join(root, '.env'), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const blocked = new Set(productKeys.map((key) => key.toUpperCase()));
  const inherited = Object.fromEntries(
    Object.entries(source).filter(
      ([key]) =>
        !key.toUpperCase().startsWith('APE_') &&
        !runVariable(key) &&
        !blocked.has(key.toUpperCase()) &&
        key.toUpperCase() !== 'DATABASE_URL' &&
        key.toUpperCase() !== 'NODEFAULTCURRENTDIRECTORYINEXEPATH',
    ),
  );
  for (const key of Object.keys(inherited)) {
    if (key.toUpperCase() === 'PATH')
      inherited[key] = externalPath(root, inherited[key] ?? '').join(delimiter);
  }
  return {
    ...inherited,
    NoDefaultCurrentDirectoryInExePath: '1',
    FORCE_COLOR: '0',
    NO_COLOR: '1',
    // `ape usage on`, `ape letter` and `ape report send` refuse in an agent's turn (consent-guard.ts).
    [AGENT_TURN]: '1',
  };
}

const envValue = (env: NodeJS.ProcessEnv, name: string) =>
  Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1];
const inside = (root: string, path: string) => {
  const part = relative(root, path);
  return part === '' || (!isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`));
};

/** Native Windows realpath expands 8.3 names; compare namespace spellings consistently too. */
function canonical(path: string): string {
  const real = realpathSync.native(path);
  if (real.startsWith('\\\\?\\UNC\\')) return `\\\\${real.slice(8)}`;
  return real.startsWith('\\\\?\\') ? real.slice(4) : real;
}

function externalPath(root: string, path: string): string[] {
  const product = canonical(root);
  return path.split(delimiter).flatMap((entry) => {
    const folder = entry.replace(/^"(.*)"$/, '$1');
    if (!isAbsolute(folder) || inside(resolve(root), resolve(folder))) return [];
    try {
      const directory = canonical(folder);
      return inside(product, directory) ? [] : [directory];
    } catch {
      return [];
    }
  });
}

/** Search only absolute PATH folders; real paths also exclude symlinked product folders. */
export function resolveAgent(
  bin: string,
  root: string,
  env: NodeJS.ProcessEnv,
  platform = process.platform,
): string | null {
  const product = canonical(root);
  const extensions = platform === 'win32' ? ['.exe', '.com', '.cmd', '.bat'] : [''];
  for (const directory of externalPath(root, envValue(env, 'PATH') ?? '')) {
    for (const ext of extensions) {
      try {
        const file = canonical(join(directory, `${bin}${ext}`));
        if (inside(product, file) || !statSync(file).isFile()) continue;
        accessSync(file, platform === 'win32' ? constants.F_OK : constants.X_OK);
        // cmd expands these characters even within quotes; do not launch such paths via a shell.
        if (/\.(cmd|bat)$/i.test(file) && /[%!"\r\n]/.test(file)) continue;
        return file;
      } catch {
        /* Missing or unusable PATH candidates are skipped. */
      }
    }
  }
  return bin === 'claude' && platform === 'win32' ? desktopClaude(root, env) : null;
}

/** Prefer PATH; otherwise use the newest installed desktop CLI outside the product. */
function desktopClaude(root: string, env: NodeJS.ProcessEnv): string | null {
  const appdata = envValue(env, 'APPDATA');
  if (!appdata || !isAbsolute(appdata)) return null;
  try {
    const folder = canonical(join(appdata, 'Claude', 'claude-code'));
    if (inside(canonical(root), folder)) return null;
    const versions = readdirSync(folder).filter((name) => /^\d+\.\d+\.\d+$/.test(name));
    versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const version of versions) {
      try {
        const file = canonical(join(folder, version, 'claude.exe'));
        if (!inside(canonical(root), file) && statSync(file).isFile()) return file;
      } catch {
        /* A partially installed version does not hide a usable older one. */
      }
    }
  } catch {
    /* Desktop is optional. */
  }
  return null;
}

/** Only validated overrides, code-owned permissions and generated image paths add quoted values. */
function shimArguments(args: string[], root: string, cwd: string, examples?: string): string {
  const allowed = shimPermissionArgs(root, cwd);
  return args
    .map((arg, index) => {
      if (/^[A-Za-z0-9_-]+$/.test(arg)) return arg;
      if (
        allowed.has(arg) ||
        guardArgument(arg) ||
        isOverrideArgument(args[index - 1], arg) ||
        (args[index - 1] === '-c' &&
          (arg === codexTrust(cwd) ||
            CODEX_WINDOWS_OVERRIDES.includes(arg) ||
            arg === codexGitShell(cwd, root, examples) ||
            arg === CODEX_TURN_SHELL ||
            arg === codexFilesystem('design', cwd, root)[0] ||
            arg === codexFilesystem('coding', cwd, root, examples)[0]))
      ) {
        // cmd cannot quote a literal quote safely inside these values; Windows paths cannot hold one.
        if (/[%!\r\n]/.test(arg) || /["\r\n]/.test(cwd)) throw chatError('chat.invalid');
        return `"${arg.replaceAll('"', '""')}"`;
      }
      const path = resolve(cwd, arg);
      const local = relative(root, path).replace(/\\/g, '/');
      if (
        !['--image', '--file'].includes(args[index - 1] ?? '') ||
        // A relative path is allowed only for Codex's --image (FU2): it is resolved above.
        (!isAbsolute(arg) && args[index - 1] !== '--image') ||
        /[%!"\r\n]/.test(arg) ||
        !/^\.ape\/chats\/[a-z0-9-]{1,40}\/files\/[a-f0-9-]{36}\.(png|jpg|webp)$/.test(local) ||
        canonical(path).toLowerCase() !== join(canonical(root), local).toLowerCase()
      )
        throw chatError('chat.invalid');
      return `"${arg}"`;
    })
    .join(' ');
}

function agentOptions(
  spec: Parameters<Start>[0],
  cwd: string,
  env: NodeJS.ProcessEnv,
  bin: string,
  args: string[],
): SpawnOptions {
  const claudeTemp = bin === 'claude' ? spec.env?.CLAUDE_CODE_TMPDIR : undefined;
  const codexGit = bin === 'codex' && spec.env && worktreeGitTrust(cwd, spec.env);
  return {
    cwd,
    env: {
      ...(claudeTemp || codexGit
        ? Object.fromEntries(
            Object.entries(env).filter(
              ([key]) =>
                !(claudeTemp && key.toUpperCase() === 'CLAUDE_CODE_TMPDIR') &&
                !(codexGit && /^GIT_/i.test(key)),
            ),
          )
        : env),
      ...codexGit,
      ...(claudeTemp ? { CLAUDE_CODE_TMPDIR: claudeTemp } : {}),
      ...(spec.env?.[migrationTurnEnv] ? { [migrationTurnEnv]: spec.env[migrationTurnEnv] } : {}),
      // OpenCode denies come from spec.env on turns; version probes carry no overlay.
      ...(bin === 'opencode' && spec.env?.OPENCODE_CONFIG_CONTENT !== undefined
        ? { OPENCODE_CONFIG_CONTENT: spec.env.OPENCODE_CONFIG_CONTENT }
        : {}),
    },
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: spec.json
      ? ['pipe', 'pipe', 'pipe']
      : ['ignore', args[0] === '--version' ? 'pipe' : 'ignore', 'ignore'],
  };
}

/** Pin external executables, retrying misses against the original search path. */
export function agentStart(root: string, source: NodeJS.ProcessEnv = process.env): Start {
  const env = turnEnvironment(source, root);
  const originalPath = envValue(env, 'PATH') === undefined ? '' : (envValue(source, 'PATH') ?? '');
  const search = { PATH: originalPath, APPDATA: envValue(env, 'APPDATA') };
  // Do not let process.env.ComSpec (possibly loaded from the product) choose our interpreter.
  const shell =
    process.platform === 'win32'
      ? resolveAgent('cmd', root, { PATH: join(envValue(source, 'SYSTEMROOT') ?? '', 'System32') })
      : null;
  const locate = (bin: string) => {
    const file = resolveAgent(bin, root, search);
    if (!file) return null;
    const shim =
      process.platform === 'win32' && /\.(cmd|bat)$/i.test(file) ? resolveShim(file) : undefined;
    return { file, shim };
  };
  const paths = new Map(
    AGENT_DEFS.filter((def) => def.headless).map((def) => [def.bin, locate(def.bin)]),
  );
  return (spec, cwd) => {
    const bin = spec.args[1] as string;
    // The bridge gets the studio's turn environment; it passes the agent only its own allowlist.
    if (bin === ACP_BRIDGE)
      return spawn(process.execPath, acpBridgeArgs(spec.args[2] as string), {
        ...agentOptions(spec, cwd, env, bin, []),
        stdio: acpBridgeStdio(),
      });
    const target = paths.get(bin) ?? (paths.has(bin) ? locate(bin) : null);
    if (!target)
      throw Object.assign(chatError('chat.unavailable', { agent: agentName(bin) }), {
        code: 'ENOENT',
      });
    paths.set(bin, target);
    const { file, shim } = target;
    const args = spec.args.slice(2);
    const options = agentOptions(spec, cwd, env, bin, args);
    if (shim) return spawn(shim.file, [...shim.args, ...args], options);
    if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
      if (!shell) throw chatError('chat.unavailable', { agent: agentName(bin) });
      return shellChild(
        spawn(`"${file}" ${shimArguments(args, root, cwd, spec.env?.[CODEX_EXAMPLES_ENV])}`, {
          ...options,
          shell,
        }),
      );
    }
    return spawn(file, args, options);
  };
}
