// The console's addresses and environment, read when it starts rather than when it is built, so
// one build runs anywhere: in staging and in production, on any address.
import type { AdminOptions } from './admin.tsx';
import type { Environment } from './components/EnvBadge.tsx';
import { exportRootPath } from './prototype/page.ts';

/** Where the console reads them: beside its own files. */
export const CONSOLE_SETTINGS_PATH = '/console.json';

/** `/console.json`, or under the root of a prototype export served under another path. */
const settingsPath = () => `${exportRootPath() ?? '/'}console.json`;

/** What `/console.json` may say; anything else in it is left out. */
export type ConsoleSettings = Pick<AdminOptions, 'apiUrl' | 'appUrl' | 'environment'>;

const ENVIRONMENTS: readonly Environment[] = ['development', 'preview', 'staging', 'production'];
const isUrl = (value: unknown): value is string =>
  typeof value === 'string' && URL.canParse(value) && /^https?:/.test(value);

/** The settings a `/console.json` answer holds; none when there is no file (it isn't JSON). */
async function read(fetcher: typeof fetch): Promise<Partial<ConsoleSettings>> {
  try {
    const response = await fetcher(settingsPath(), { cache: 'no-store' });
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return {};
    const body = (await response.json()) as Record<string, unknown>;
    return {
      ...(isUrl(body.apiUrl) ? { apiUrl: body.apiUrl } : {}),
      ...(isUrl(body.appUrl) ? { appUrl: body.appUrl } : {}),
      ...(ENVIRONMENTS.includes(body.environment as Environment)
        ? { environment: body.environment as Environment }
        : {}),
    };
  } catch {
    return {};
  }
}

/**
 * The console's options with what its server says when it starts: `/console.json`,
 * `{ apiUrl, appUrl, environment }`, which `ape server setup` serves from the server's settings.
 * Without one (development, a static export) the options stay as given.
 *
 * ```ts
 * const options = await withConsoleSettings({ apiUrl: import.meta.env.VITE_API_URL ?? '…', … });
 * ```
 */
export async function withConsoleSettings<T extends ConsoleSettings>(
  options: T,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): Promise<T> {
  return { ...options, ...(await read(fetcher)) };
}
