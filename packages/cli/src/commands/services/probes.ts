import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';

export async function storage(value: string, signal: AbortSignal): Promise<boolean> {
  const url = new URL(value);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  url.username = '';
  url.password = '';
  // An unsigned S3 request can be denied by a reachable store.
  await fetch(url, { method: 'HEAD', redirect: 'manual', signal });
  return true;
}

export async function redis(value: string, signal: AbortSignal): Promise<boolean> {
  // Let ioredis resolve the address and handle TLS and authentication, as it does in the app.
  const client = new Redis(value, {
    lazyConnect: true,
    retryStrategy: () => null,
    enableReadyCheck: false,
    disableClientInfo: true,
    protocol: 2,
  });
  const disconnect = () => client.disconnect();
  client.on('error', () => {});
  signal.addEventListener('abort', disconnect, { once: true });
  try {
    return (await client.ping()) === 'PONG';
  } finally {
    signal.removeEventListener('abort', disconnect);
    disconnect();
  }
}

/** pg reads its defaults from process.env. Give it the check's environment in its own process. */
export function postgres(
  value: string,
  signal: AbortSignal,
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<boolean> {
  const source = import.meta.url.endsWith('.ts');
  const script = new URL(source ? './postgres-probe.ts' : './postgres-probe.js', import.meta.url);
  // A tracked .env.example may supply database settings. It cannot preload code into this probe.
  const settings = Object.fromEntries(
    Object.entries(env).filter(([key]) => key.toUpperCase() !== 'NODE_OPTIONS'),
  );
  const child = spawn(process.execPath, [fileURLToPath(script)], {
    env: { ...settings, DATABASE_URL: value },
    cwd,
    signal,
    stdio: 'ignore',
    windowsHide: true,
  });
  return new Promise((resolve) => {
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });
}
