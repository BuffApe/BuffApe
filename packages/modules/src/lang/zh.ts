// Chinese (Simplified) (`zh`): the modules' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../<module>/locales/zh.json`), and lists each module's file below under its module key (`errors: errorsFr`).
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import aiZh from '../ai/locales/zh.json' with { type: 'json' };
import assistantZh from '../assistant/locales/zh.json' with { type: 'json' };
import automationZh from '../automation/locales/zh.json' with { type: 'json' };
import connectZh from '../connect/locales/zh.json' with { type: 'json' };
import consentZh from '../consent/locales/zh.json' with { type: 'json' };
import contentZh from '../content/locales/zh.json' with { type: 'json' };
import devicesZh from '../devices/locales/zh.json' with { type: 'json' };
import errorsZh from '../errors/locales/zh.json' with { type: 'json' };
import gatewayZh from '../gateway/locales/zh.json' with { type: 'json' };
import generationZh from '../generation/locales/zh.json' with { type: 'json' };
import hostZh from '../host/locales/zh.json' with { type: 'json' };
import identityZh from '../identity/locales/zh.json' with { type: 'json' };
import inboxZh from '../inbox/locales/zh.json' with { type: 'json' };
import mailboxesZh from '../mailboxes/locales/zh.json' with { type: 'json' };
import notificationsZh from '../notifications/locales/zh.json' with { type: 'json' };
import opsZh from '../ops/locales/zh.json' with { type: 'json' };
import privacyZh from '../privacy/locales/zh.json' with { type: 'json' };
import profilesZh from '../profiles/locales/zh.json' with { type: 'json' };
import pushZh from '../push/locales/zh.json' with { type: 'json' };
import realtimeZh from '../realtime/locales/zh.json' with { type: 'json' };
import rulesZh from '../rules/locales/zh.json' with { type: 'json' };
import safetyZh from '../safety/locales/zh.json' with { type: 'json' };
import uploadsZh from '../uploads/locales/zh.json' with { type: 'json' };

const chinese: Readonly<Record<string, Messages>> = {
  ai: aiZh,
  assistant: assistantZh,
  automation: automationZh,
  connect: connectZh,
  consent: consentZh,
  content: contentZh,
  devices: devicesZh,
  errors: errorsZh,
  gateway: gatewayZh,
  generation: generationZh,
  host: hostZh,
  identity: identityZh,
  inbox: inboxZh,
  mailboxes: mailboxesZh,
  notifications: notificationsZh,
  ops: opsZh,
  privacy: privacyZh,
  profiles: profilesZh,
  push: pushZh,
  realtime: realtimeZh,
  rules: rulesZh,
  safety: safetyZh,
  uploads: uploadsZh,
};
export default chinese;
