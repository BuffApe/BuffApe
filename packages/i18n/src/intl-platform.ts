import type { IntlLoaders } from './ensure-intl.ts';

/** Web and Node use the engine's Intl. */
export async function installIntl(
  _locales: readonly string[],
  _loaders: IntlLoaders,
  _warn: (error: unknown) => void,
): Promise<void> {}
