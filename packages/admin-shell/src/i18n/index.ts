import { type Catalog, mergeCatalogs } from '@buffcore/i18n';
import aiEn from './ai.en.ts';
import aiEs from './ai.es.json' with { type: 'json' };
import alertsEn from './alerts.en.ts';
import alertsEs from './alerts.es.json' with { type: 'json' };
import analyticsEn from './analytics.en.ts';
import analyticsEs from './analytics.es.json' with { type: 'json' };
import approvalsEn from './approvals.en.ts';
import approvalsEs from './approvals.es.json' with { type: 'json' };
import assistantEn from './assistant.en.ts';
import assistantEs from './assistant.es.json' with { type: 'json' };
import automationEn from './automation.en.ts';
import automationEs from './automation.es.json' with { type: 'json' };
import connectEn from './connect.en.ts';
import connectEs from './connect.es.json' with { type: 'json' };
import consentEn from './consent.en.ts';
import consentEs from './consent.es.json' with { type: 'json' };
import contentEn from './content.en.ts';
import contentEs from './content.es.json' with { type: 'json' };
import devicesEn from './devices.en.ts';
import devicesEs from './devices.es.json' with { type: 'json' };
import en from './en.ts';
import es from './es.json' with { type: 'json' };
import generationEn from './generation.en.ts';
import generationEs from './generation.es.json' with { type: 'json' };
import inboxEn from './inbox.en.ts';
import inboxEs from './inbox.es.json' with { type: 'json' };
import jobsEn from './jobs.en.ts';
import jobsEs from './jobs.es.json' with { type: 'json' };
import messagesEn from './messages.en.ts';
import messagesEs from './messages.es.json' with { type: 'json' };
import opsEn from './ops.en.ts';
import opsEs from './ops.es.json' with { type: 'json' };
import overviewEn from './overview.en.ts';
import overviewEs from './overview.es.json' with { type: 'json' };
import passkeysEn from './passkeys.en.ts';
import passkeysEs from './passkeys.es.json' with { type: 'json' };
import peopleEn from './people.en.ts';
import peopleEs from './people.es.json' with { type: 'json' };
import previewEn from './preview.en.ts';
import previewEs from './preview.es.json' with { type: 'json' };
import privacyEn from './privacy.en.ts';
import privacyEs from './privacy.es.json' with { type: 'json' };
import realtimeEn from './realtime.en.ts';
import realtimeEs from './realtime.es.json' with { type: 'json' };
import rightsEn from './rights.en.ts';
import rightsEs from './rights.es.json' with { type: 'json' };
import rulesEn from './rules.en.ts';
import rulesEs from './rules.es.json' with { type: 'json' };
import servicesEn from './services.en.ts';
import servicesEs from './services.es.json' with { type: 'json' };
import showcaseEn from './showcase.en.ts';
import showcaseEs from './showcase.es.json' with { type: 'json' };

/**
 * The strings of the console's areas, one catalog each, so no two slices edit the same file.
 * To add an area: write `<area>.en.ts` (default export: the English messages) and `<area>.es.json`
 * beside this file, import both here, and add `{ en: areaEn, es: areaEs }` to the list.
 */
const areas: readonly Catalog[] = [
  { en: peopleEn, es: peopleEs },
  { en: inboxEn, es: inboxEs },
  { en: previewEn, es: previewEs },
  { en: contentEn, es: contentEs },
  { en: aiEn, es: aiEs },
  { en: generationEn, es: generationEs },
  { en: opsEn, es: opsEs },
  { en: realtimeEn, es: realtimeEs },
  { en: devicesEn, es: devicesEs },
  { en: consentEn, es: consentEs },
  { en: privacyEn, es: privacyEs },
  { en: messagesEn, es: messagesEs },
  { en: servicesEn, es: servicesEs },
  { en: overviewEn, es: overviewEs },
  { en: automationEn, es: automationEs },
  { en: analyticsEn, es: analyticsEs },
  { en: connectEn, es: connectEs },
  { en: showcaseEn, es: showcaseEs },
  { en: rightsEn, es: rightsEs },
  { en: approvalsEn, es: approvalsEs },
  { en: assistantEn, es: assistantEs },
  { en: rulesEn, es: rulesEs },
  { en: jobsEn, es: jobsEs },
  { en: alertsEn, es: alertsEs },
  { en: passkeysEn, es: passkeysEs },
];

/** The console's own strings: `en.ts` and `es.json`, then every area's. */
const merged = mergeCatalogs([{ en, es }, ...areas]);
export const adminCatalog: Catalog = { ...merged, en: merged.en ?? en };
