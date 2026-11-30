import { decideInboxFlag } from '@buffcore/contracts/inbox';
import { defineModule, handle, type ModuleManifest } from '@buffcore/server';
import { inboxKinds } from '../inbox/index.ts';
import { notificationKinds } from '../notifications/index.ts';
import { SAFETY_DEFAULTS, type SafetyConfig, setSafetyConfig } from './config.ts';
import { decideFlag, FLAG } from './flags.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { pageJob, pageKinds, pageLater } from './paging.ts';

/**
 * The `safety` feature (PRIVACY_SECURITY.md#safety-flags): safety flags, an inbox kind it adds.
 * Product code raises them, a "Report a problem" category can land as one, a person decides each
 * in the console (`safety.decide_flag`), and the product hears the decision (`onFlagDecided`).
 */
export function safetyModule(config: SafetyConfig = {}): ModuleManifest {
  const manifest = defineModule({
    key: 'safety',
    description:
      "Safety flags: an inbox kind with a severity that product code raises (or a report category lands as), listed gravest first in Safety; a flag at or above the product's pageAt pages every active Owner by email and push, and again after 15 minutes if nobody touched it; a person decides each one, resolved or not a concern, with a note, and the product hears the decision.",
    requires: { modules: ['identity', 'audit', 'inbox', 'notifications'] },
    routes: [
      handle(decideInboxFlag, async ({ params, body }, ctx) => {
        await decideFlag(ctx, params.itemId, body);
        return { ok: true };
      }),
    ],
    jobs: [pageJob],
    // Opening a flag is an audited read, and one that pages is paged once it commits.
    contributes: [
      inboxKinds.add({ [FLAG]: { audited: true, opened: pageLater } }),
      notificationKinds.add(pageKinds),
    ],
    catalog: { en, es },
  });
  setSafetyConfig(manifest, { ...SAFETY_DEFAULTS, ...config });
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default safetyModule();
