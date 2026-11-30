import { defineProduct, FEATURES, type Feature } from '@buffcore/config';
import { type Actor, type App, reachableRoutes, resolveComposition } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buffcoreModules } from './index.ts';
import { defineRealtime } from './realtime/config.ts';

/**
 * What BuffCore offers to machines (API keys, MCP clients) and agents (CONNECT.md), with every
 * feature this release has turned on: each offered route by its key, `<module>.<name>`, in module
 * order. A change to this list changes what can leave through machine doors, so it shows in
 * review. Approvals, dials, credentials, operators, invite codes and changes to rights are never
 * offered; who can do what in an account is, read-only.
 */
const OFFERED = [
  'identity.resend_email_check',
  'identity.list_rights',
  'identity.list_part_offers',
  'errors.list_groups',
  'ops.list_switches',
  'ops.switch_off',
  'ops.switch_on',
  'ops.get_status',
  'inbox.list_items',
  'inbox.reply_to_report',
  'content.list_sets',
  'profiles.pause_profile',
  'profiles.resume_profile',
  'devices.remove_device',
  'ai.get_call_totals',
  'ai.get_usage',
  'automation.list_dials',
  'automation.list_playbooks',
  'automation.read_playbook',
  'analytics.get_counts',
  'connect.look_up_display_id',
  'connect.describe_product',
  'connect.list_reachable',
];

/** Every feature up to v0.6, each with the least configuration it takes. */
const features = (Object.keys(FEATURES) as Feature[]).filter(
  (f) => Number(FEATURES[f].since.split('.')[1]) <= 6,
);
const product = defineProduct({
  name: 'everything',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features,
});
const modules = buffcoreModules(product, {
  profiles: { displayPrefix: 'P', settings: z.object({}) },
  devices: { pairing: { digits: 6, minutes: 10 }, gate: { digits: 4, tries: 3, waitSeconds: 30 } },
  consent: { kinds: {}, methods: {} },
  realtime: defineRealtime({ path: '/v1/live/ws', messages: [], ticketSeconds: 60 }),
  ai: { classes: {}, profiles: {} },
  generation: { kinds: {}, qa: { class: 'internal', instructions: {} } },
  uploads: { kinds: {} },
  automation: { classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' } },
  aiGateway: { class: 'internal' },
});

const offered = modules.flatMap((m) =>
  (m.routes ?? [])
    .filter(({ route }) => route.mcp)
    .map((bound) => ({ key: `${m.key}.${bound.route.name}`, module: m, ...bound })),
);

describe('the routes BuffCore offers to machines and agents', () => {
  it('are the ones the decision lists, and no more', () => {
    expect(features).toContain('mcp-server');
    expect(offered.map((o) => o.key)).toEqual(OFFERED);
  });

  it('carry no sensitive kind, so all of them are open with nothing let out', () => {
    for (const { key, route } of offered) expect(route.carries ?? [], key).toEqual([]);
    // The door rules agree: an MCP client acting for the Owner, and an agent, reach exactly these.
    const app = { composition: resolveComposition({ modules }), product } as unknown as App;
    const mcp: Actor = { kind: 'operator', id: 'owner', roles: ['owner'], via: 'mcp' };
    const agent: Actor = { kind: 'agent', id: 'ops.weekly_summary' };
    for (const actor of [mcp, agent]) {
      const reached = reachableRoutes(app, actor).map((r) => `${r.module}.${r.route.name}`);
      expect(reached).toEqual(OFFERED);
    }
  });

  it('say what they do, for the AI that reads them', () => {
    for (const { key, route } of offered)
      expect(route.description?.length, key).toBeGreaterThan(20);
  });

  it('that act say what they change, and have a title in English and Spanish', () => {
    const actions = offered.filter(({ route }) => route.action);
    expect(actions.map((a) => a.key)).toEqual([
      'identity.resend_email_check',
      'ops.switch_off',
      'ops.switch_on',
      'inbox.reply_to_report',
      'profiles.pause_profile',
      'profiles.resume_profile',
      'devices.remove_device',
    ]);
    for (const { key, module, describe: says } of actions) {
      expect(says, key).toBeTypeOf('function');
      const title = key.replace('.', '.actions.');
      expect(module.catalog?.en?.[title], key).toBeTruthy();
      expect(module.catalog?.es?.[title], key).toBeTruthy();
    }
  });
});
