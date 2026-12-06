import { proposeHostSettings, readHostSettings } from '@buffcore/contracts/services';
import { defineModule, handle, type ModuleManifest } from '@buffcore/server';
import { requesterLive } from '../rules/index.ts';
import { authenticateHost, hostIsLive, hostKind } from './auth.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import {
  applyProposal,
  checkAllowList,
  checkProposal,
  describeProposal,
  readHostFields,
} from './settings.ts';

/**
 * The host's path (HS1, IDENTITY_ACCESS.md), composed only when the product sets `hostSettings`:
 * the `host` kind, signed in with the host's key, reads the allow-listed fields of one service and
 * proposes changes, each applied only when an Owner approves it in Automation › Approvals.
 */
export function hostModule(): ModuleManifest {
  return defineModule({
    key: 'host',
    description:
      "The host's path: with hostSettings in buffcore.config.ts, the host's agent, signed in with the host's key, reads the allow-listed fields of one service (a secret only as set or not) and proposes changes, a secret only as the host's reference; each waits for an Owner's approval, and every read, proposal and change is audited without values.",
    requires: { modules: ['ops', 'rules'] },
    routes: [
      handle(readHostSettings, async (_req, ctx) => readHostFields(ctx)),
      handle(proposeHostSettings, async ({ body }, ctx) => applyProposal(ctx, body.fields), {
        check: ({ body }, ctx) => checkProposal(ctx, body.fields),
        describe: describeProposal,
      }),
    ],
    hooks: { 'server.authenticate': authenticateHost },
    contributes: [hostKind, requesterLive.add(hostIsLive)],
    catalog: { en, es },
    // The allow-list names a declared service and its fields, or the API doesn't start.
    plugin: async (_fastify, app) => checkAllowList(app),
  });
}
