import type { ProductConfig } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import type { PrivacyConfig } from '@buffcore/modules/privacy';
import { defineApp } from '@buffcore/server';
import product from '../buffcore.config.ts';
import { affiliates } from './affiliates.ts';
import { ai } from './ai.ts';
import { automation } from './automation.ts';
import { consent } from './consent.ts';
import { devices } from './devices.ts';
import { extensions } from './extensions.gen.ts';
import { generation } from './generation.ts';
import { inboxFor } from './inbox.ts';
import { withIntakeSeeds } from './intake-seeds.ts';
import intake from './modules/intake/manifest.ts';
import affiliateLinks from './modules/links/manifest.ts';
import notes from './modules/notes/manifest.ts';
import pages from './modules/pages/manifest.ts';
import { payments, paymentsCatalog } from './payments.ts';
import { profiles } from './profiles.ts';
import { realtime } from './realtime.ts';
import { uploads } from './uploads.ts';

/**
 * The playground's modules for what its config turns on: BuffCore's first, then the extensions it
 * grants (`ape add` writes the list), then its own. Privacy keeps BuffCore's defaults (a 7-day
 * hold); the v0.5 gate passes a one-minute hold.
 */
export function playgroundModules(config: ProductConfig, privacy: PrivacyConfig = {}) {
  const intakeOn = config.features.includes('consent') && config.features.includes('mcp-server');
  const modules = [
    ...buffcoreModules(config, {
      // Operators' roles and the account presets besides Owner (W9).
      identity: {
        roles: ['support', 'content'],
        accountRoles: {
          viewer: ['identity.list_rights'],
          editor: ['notes.create_note', 'notes.list_notes'],
        },
      },
      profiles,
      realtime,
      ai,
      generation,
      devices,
      consent: intakeOn ? consent : { ...consent, kinds: { family: consent.kinds.family } },
      uploads,
      privacy,
      inbox: inboxFor(config),
      automation,
      assistant: { class: 'assistant' },
      // Gateway keys' calls get the `gateway` class (`ai.ts`).
      aiGateway: { class: 'gateway' },
    }),
    ...extensions,
    // Affiliates' link redirect, which the product registers (modules/links).
    affiliateLinks,
    notes,
    pages,
    // The founder example needs consent and discovery; older feature combinations keep notes.
    ...(intakeOn ? [intake] : []),
  ];
  return intakeOn ? withIntakeSeeds(modules) : modules;
}

/** The composition: BuffCore's core and turned-on features first, then the product's modules. */
export default defineApp({
  product,
  modules: playgroundModules(product),
  settings: { payments, affiliates },
  catalogs: [paymentsCatalog],
});
