// French (`fr`): the modules' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../<module>/locales/fr.json`), and lists each module's file below under its module key (`errors: errorsFr`).
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import aiFr from '../ai/locales/fr.json' with { type: 'json' };
import assistantFr from '../assistant/locales/fr.json' with { type: 'json' };
import automationFr from '../automation/locales/fr.json' with { type: 'json' };
import connectFr from '../connect/locales/fr.json' with { type: 'json' };
import consentFr from '../consent/locales/fr.json' with { type: 'json' };
import contentFr from '../content/locales/fr.json' with { type: 'json' };
import devicesFr from '../devices/locales/fr.json' with { type: 'json' };
import errorsFr from '../errors/locales/fr.json' with { type: 'json' };
import gatewayFr from '../gateway/locales/fr.json' with { type: 'json' };
import generationFr from '../generation/locales/fr.json' with { type: 'json' };
import hostFr from '../host/locales/fr.json' with { type: 'json' };
import identityFr from '../identity/locales/fr.json' with { type: 'json' };
import inboxFr from '../inbox/locales/fr.json' with { type: 'json' };
import mailboxesFr from '../mailboxes/locales/fr.json' with { type: 'json' };
import notificationsFr from '../notifications/locales/fr.json' with { type: 'json' };
import opsFr from '../ops/locales/fr.json' with { type: 'json' };
import privacyFr from '../privacy/locales/fr.json' with { type: 'json' };
import profilesFr from '../profiles/locales/fr.json' with { type: 'json' };
import pushFr from '../push/locales/fr.json' with { type: 'json' };
import realtimeFr from '../realtime/locales/fr.json' with { type: 'json' };
import rulesFr from '../rules/locales/fr.json' with { type: 'json' };
import safetyFr from '../safety/locales/fr.json' with { type: 'json' };
import uploadsFr from '../uploads/locales/fr.json' with { type: 'json' };

const french: Readonly<Record<string, Messages>> = {
  ai: aiFr,
  assistant: assistantFr,
  automation: automationFr,
  connect: connectFr,
  consent: consentFr,
  content: contentFr,
  devices: devicesFr,
  errors: errorsFr,
  gateway: gatewayFr,
  generation: generationFr,
  host: hostFr,
  identity: identityFr,
  inbox: inboxFr,
  mailboxes: mailboxesFr,
  notifications: notificationsFr,
  ops: opsFr,
  privacy: privacyFr,
  profiles: profilesFr,
  push: pushFr,
  realtime: realtimeFr,
  rules: rulesFr,
  safety: safetyFr,
  uploads: uploadsFr,
};
export default french;
