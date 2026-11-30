import { defineModule, type ModuleManifest } from '@buffcore/server';
import { notificationKinds } from '../notifications/index.ts';
import { type InboxConfig, setInboxConfig } from './config.ts';
import { InboxItem, ProblemReport } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { inboxPrivacy } from './privacy.ts';
import { replyKinds } from './reply.ts';
import { routes } from './routes.ts';

/** The inbox (core): one queue for everything that needs a person. */
export function inboxModule(config: InboxConfig = {}): ModuleManifest {
  const manifest = defineModule({
    key: 'inbox',
    description:
      'One queue for everything that needs a person. Modules open an item for what they need reviewed and resolve it when their own action finishes it; packages add kinds of item (safety adds flags, each with a severity); members and profiles on a device report problems from the app, into Support or as flags by category, and an Owner replies to one by email or closes it; operators list, read and assign items.',
    requires: { modules: ['identity'] },
    entities: [InboxItem, ProblemReport],
    migrations,
    routes,
    catalog: { en, es },
    contributes: [notificationKinds.add(replyKinds), ...inboxPrivacy],
  });
  setInboxConfig(manifest, config);
  return manifest;
}

export default inboxModule();
