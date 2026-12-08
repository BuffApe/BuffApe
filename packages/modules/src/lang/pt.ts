// Portuguese (Brazilian) (`pt`): the modules' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../<module>/locales/pt.json`), and lists each module's file below under its module key (`errors: errorsPt`).
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import aiPt from '../ai/locales/pt.json' with { type: 'json' };
import assistantPt from '../assistant/locales/pt.json' with { type: 'json' };
import automationPt from '../automation/locales/pt.json' with { type: 'json' };
import connectPt from '../connect/locales/pt.json' with { type: 'json' };
import consentPt from '../consent/locales/pt.json' with { type: 'json' };
import contentPt from '../content/locales/pt.json' with { type: 'json' };
import devicesPt from '../devices/locales/pt.json' with { type: 'json' };
import errorsPt from '../errors/locales/pt.json' with { type: 'json' };
import gatewayPt from '../gateway/locales/pt.json' with { type: 'json' };
import generationPt from '../generation/locales/pt.json' with { type: 'json' };
import hostPt from '../host/locales/pt.json' with { type: 'json' };
import identityPt from '../identity/locales/pt.json' with { type: 'json' };
import inboxPt from '../inbox/locales/pt.json' with { type: 'json' };
import mailboxesPt from '../mailboxes/locales/pt.json' with { type: 'json' };
import notificationsPt from '../notifications/locales/pt.json' with { type: 'json' };
import opsPt from '../ops/locales/pt.json' with { type: 'json' };
import privacyPt from '../privacy/locales/pt.json' with { type: 'json' };
import profilesPt from '../profiles/locales/pt.json' with { type: 'json' };
import pushPt from '../push/locales/pt.json' with { type: 'json' };
import realtimePt from '../realtime/locales/pt.json' with { type: 'json' };
import rulesPt from '../rules/locales/pt.json' with { type: 'json' };
import safetyPt from '../safety/locales/pt.json' with { type: 'json' };
import uploadsPt from '../uploads/locales/pt.json' with { type: 'json' };

const portuguese: Readonly<Record<string, Messages>> = {
  ai: aiPt,
  assistant: assistantPt,
  automation: automationPt,
  connect: connectPt,
  consent: consentPt,
  content: contentPt,
  devices: devicesPt,
  errors: errorsPt,
  gateway: gatewayPt,
  generation: generationPt,
  host: hostPt,
  identity: identityPt,
  inbox: inboxPt,
  mailboxes: mailboxesPt,
  notifications: notificationsPt,
  ops: opsPt,
  privacy: privacyPt,
  profiles: profilesPt,
  push: pushPt,
  realtime: realtimePt,
  rules: rulesPt,
  safety: safetyPt,
  uploads: uploadsPt,
};
export default portuguese;
