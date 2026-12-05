// `hardening.refuseDebugOptions` where BuffCore starts the processes (`ape dev`) or writes what
// starts them (`ape server setup`): a NODE_OPTIONS Node would read before any code runs is
// refused before anything starts (`debug-options.ts` in @buffcore/config).
import { debugStartOptions, type Hardening } from '@buffcore/config';
import { createI18n } from '@buffcore/i18n';
import { en } from './hardening.en.ts';
import { es } from './hardening.es.ts';

const translator = createI18n({ catalogs: [{ en, es }] });

/** Throws, naming the options, when the setting is on and a NODE_OPTIONS carries any. */
export function refuseDebugStart(
  hardening: Hardening | undefined,
  nodeOptions: Readonly<Record<string, string | undefined>>,
): void {
  for (const [where, value] of Object.entries(nodeOptions)) {
    const found = debugStartOptions(hardening, [value]);
    if (found.length)
      throw new Error(
        translator.t(new Intl.NumberFormat().resolvedOptions().locale, 'hardening.refused', {
          where,
          found: found.join(', '),
        }),
      );
  }
}
