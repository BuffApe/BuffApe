import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { uiFolder } from '../../project.ts';
import { type Start, startChild } from './runner.ts';

export const defaultStudioPort = (apiPort: number): number => apiPort + 10;

/** Expo's precedence, including an explicit empty value. */
function appStudioOrigin(app: string | undefined, environment: NodeJS.ProcessEnv) {
  if (environment.EXPO_PUBLIC_STUDIO_ORIGIN !== undefined)
    return environment.EXPO_PUBLIC_STUDIO_ORIGIN;
  if (!app || ['1', 'true'].includes(environment.EXPO_NO_DOTENV?.toLowerCase() ?? '')) return;
  for (const file of ['.env.development.local', '.env.local', '.env.development', '.env']) {
    try {
      const value = parseEnv(readFileSync(join(app, file), 'utf8')).EXPO_PUBLIC_STUDIO_ORIGIN;
      if (value !== undefined) return value;
    } catch {
      /* Expo also skips an absent dotenv file. */
    }
  }
}

/** Keep explicit origins, except the localhost spelling of this exact local listener. */
export function studioLaunchOrigin(
  app: string | undefined,
  bound: string | undefined,
  environment = process.env,
) {
  const configured = appStudioOrigin(app, environment);
  if (configured === undefined) return bound ?? '';
  try {
    const a = new URL(configured);
    const b = new URL(bound ?? '');
    if (
      a.origin === configured &&
      a.hostname === 'localhost' &&
      b.hostname === '127.0.0.1' &&
      a.protocol === b.protocol &&
      a.port === b.port
    )
      return b.origin;
  } catch {
    /* Invalid or non-local input stays the product's setting. */
  }
  return undefined;
}

/** listenLocal binds 127.0.0.1; its returned port, including --port 0, is authoritative. */
export function localStudioOrigin(
  port: number,
  address = '127.0.0.1',
  scheme: 'http:' | 'https:' = 'http:',
): string | undefined {
  return Number.isInteger(port) && port > 0 && port <= 65535
    ? new URL(
        `${scheme}//${address.includes(':') && !address.startsWith('[') ? `[${address}]` : address}:${port}`,
      ).origin
    : undefined;
}

/** Pass the bound address to the dev child unless the product supplied its own. */
export function studioDevStart(origin: () => string | undefined, start: Start = startChild): Start {
  return (spec, cwd, turn) => {
    const environment = spec.environment ?? process.env;
    if (environment.APE_ENV !== undefined && environment.APE_ENV !== 'development')
      return start(spec, cwd, turn);
    const address = studioLaunchOrigin(uiFolder(cwd, 'app'), origin(), environment);
    if (address === undefined) return start(spec, cwd, turn);
    return start(
      { ...spec, environment: { ...environment, EXPO_PUBLIC_STUDIO_ORIGIN: address ?? '' } },
      cwd,
      turn,
    );
  };
}
