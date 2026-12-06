import { defineProduct, FEATURES, type Feature } from '@buffcore/config';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { buffcoreModules } from './index.ts';
import { defineRealtime } from './realtime/config.ts';

// Include every feature, even actions that are never offered to machines or agents.
const product = defineProduct({
  name: 'action-titles',
  buffcore: '0.8.12',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: Object.keys(FEATURES) as Feature[],
  hostSettings: { service: 'smtp', fields: ['host'] },
});
const modules = buffcoreModules(product, {
  profiles: { displayPrefix: 'P', settings: z.object({}) },
  devices: { pairing: { digits: 6, minutes: 10 }, gate: { digits: 4, tries: 3, waitSeconds: 30 } },
  consent: { kinds: {}, methods: {} },
  realtime: defineRealtime({ path: '/v1/live/ws', messages: [], ticketSeconds: 60 }),
  ai: { classes: { internal: { providers: [], personal: true } }, profiles: {} },
  generation: { kinds: {}, qa: { class: 'internal', instructions: {} } },
  uploads: { kinds: {} },
  automation: { classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' } },
  assistant: { class: 'internal' },
  aiGateway: { class: 'internal' },
});

it('every registered action has its own plain title in English and Spanish', () => {
  const missing: string[] = [];
  for (const module of modules) {
    for (const { route } of module.routes ?? []) {
      if (!route.action) continue;
      const key = `${module.key}.${route.name}`;
      const message = key.replace('.', '.actions.');
      for (const locale of product.locales) {
        // Read each language directly: English fallback must not hide missing Spanish.
        const title = module.catalog?.[locale]?.[message]?.trim();
        if (!title || title === key || title === message) missing.push(`${locale}: ${message}`);
      }
    }
  }
  expect(missing).toEqual([]);
});
