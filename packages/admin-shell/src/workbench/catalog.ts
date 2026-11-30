// The workbench's strings, in English and Spanish.
import type { Catalog } from '@buffcore/i18n';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };

export const workbenchCatalog: Catalog = { en, es };
