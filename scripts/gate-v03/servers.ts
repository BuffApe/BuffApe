// The gate's development servers: the playground's web app (Metro) and its admin console (Vite),
// on ports of their own.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';

export interface Server {
  url: string;
  stop(): void;
}

/** Stops a server started through a shell, and whatever still listens on its port (Windows). */
function stopper(child: ChildProcess, port: string) {
  return () => {
    if (process.platform !== 'win32' || !child.pid) return void child.kill();
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    const netstat = spawnSync('netstat', ['-ano'], { encoding: 'utf8' }).stdout ?? '';
    for (const line of netstat.split(/\r?\n/)) {
      const [, local, , state, pid] = line.trim().split(/\s+/);
      if (state === 'LISTENING' && local?.endsWith(`:${port}`) && pid) {
        spawnSync('taskkill', ['/pid', pid, '/T', '/F'], { stdio: 'ignore' });
      }
    }
  };
}

/** Starts `command` in `cwd` and waits until `url` answers (the first bundle can take a while). */
async function start(
  name: string,
  cwd: string,
  command: string,
  url: string,
  env: NodeJS.ProcessEnv,
): Promise<Server> {
  const child = spawn(command, {
    cwd,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
  let output = '';
  child.stdout?.on('data', (d: Buffer) => {
    output += d.toString();
  });
  child.stderr?.on('data', (d: Buffer) => {
    output += d.toString();
  });
  const stop = stopper(child, new URL(url).port);
  const until = Date.now() + 180_000;
  while (Date.now() < until) {
    const ok = await fetch(url).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return { url, stop };
    if (child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  stop();
  throw new Error(`${name} did not start at ${url}:\n${output.slice(-2000)}`);
}

/**
 * The web app, its Metro cache cleared (a cached route list can miss a new page). `api`: the API
 * it calls (built into the bundle), when not the development one.
 */
export function startApp(root: string, port: number, api?: string): Promise<Server> {
  const cwd = join(root, 'apps', 'playground', 'app');
  const env = {
    CI: '1',
    EXPO_NO_TELEMETRY: '1',
    BROWSER: 'none',
    ...(api ? { EXPO_PUBLIC_API_URL: api } : {}),
  };
  const command = `pnpm exec expo start --web --port ${port} --clear`;
  return start('web app', cwd, command, `http://localhost:${port}/`, env);
}

export function startAdmin(
  root: string,
  port: number,
  appUrl: string,
  api?: string,
): Promise<Server> {
  const cwd = join(root, 'apps', 'playground', 'admin');
  const command = `pnpm exec vite --port ${port} --strictPort`;
  return start('admin', cwd, command, `http://localhost:${port}/prototype`, {
    VITE_APP_URL: appUrl,
    ...(api ? { VITE_API_URL: api } : {}),
  });
}
