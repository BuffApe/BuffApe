import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as path from 'node:path';
import { runInNewContext } from 'node:vm';

export type MetroMiddleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

/** Evaluate the real development configuration without starting Expo or reading product secrets. */
export function prototypeMetro(
  file: string,
  origin?: string,
  consoleOrigin = 'https://console.example.test',
  workspace?: {
    blockList: RegExp | RegExp[];
    appDir: string;
    paths: typeof path.posix;
    linkedShell: string;
  },
) {
  const env: Record<string, string | undefined> = {
    EXPO_PUBLIC_STUDIO_ORIGIN: origin,
    APE_ADMIN_URL: consoleOrigin,
  };
  const config: {
    resolver: { blockList?: RegExp | RegExp[] };
    server?: { enhanceMiddleware: (next: MetroMiddleware) => MetroMiddleware };
  } = { resolver: { blockList: workspace?.blockList } };
  const module = { exports: config };
  const absolute = path.resolve(import.meta.dirname, '../..', file);
  const scope = {
    module,
    __dirname: workspace?.appDir ?? path.dirname(absolute),
    process: { env },
    URL,
    URLSearchParams,
    require: (name: string) =>
      name === 'expo/metro-config'
        ? { getDefaultConfig: () => config }
        : name === 'node:fs'
          ? { realpathSync: (s: string) => workspace?.linkedShell ?? s, existsSync: () => false }
          : (workspace?.paths ?? path),
    prototypeRoute: undefined as
      | undefined
      | ((request: string) => { page: string; studio?: boolean }),
  };
  runInNewContext(readFileSync(absolute, 'utf8'), scope);
  const middleware = module.exports.server?.enhanceMiddleware((_req, _res, next) => next());
  if (!middleware) throw new Error('Missing prototype header middleware');
  const response = (url: string) => {
    const values = new Map([['X-Frame-Options', 'DENY']]);
    const output = {
      statusCode: 200,
      setHeader: (key: string, value: string) => values.set(key, value),
      removeHeader: (key: string) => values.delete(key),
      end: () => {},
    } as unknown as ServerResponse;
    middleware({ url, headers: {} } as IncomingMessage, output, () => {});
    return { headers: Object.fromEntries(values), status: output.statusCode };
  };
  return {
    middleware,
    env,
    blockList: config.resolver.blockList,
    headers: (url: string) => response(url).headers,
    response,
    route: (request: string) => scope.prototypeRoute?.(request),
  };
}
