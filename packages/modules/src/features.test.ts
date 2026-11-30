import { defineProduct, type Feature } from '@buffcore/config';
import { wsMessage } from '@buffcore/contracts';
import { type App, resolveComposition } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { analyticsSettings } from './analytics/config.ts';
import { automationConfig } from './automation/config.ts';
import { consentConfig } from './consent/config.ts';
import { devicesConfig } from './devices/config.ts';
import { aiGatewayConfig } from './gateway/config.ts';
import { generationConfig } from './generation/config.ts';
import { INBOX_DEFAULTS, type InboxConfig, inboxSettings } from './inbox/config.ts';
import { buffcoreModules } from './index.ts';
import { type PrivacyConfig, privacySettings, RETENTION_DEFAULTS } from './privacy/config.ts';
import { defineRealtime } from './realtime/config.ts';
import { realtimeModule } from './realtime/manifest.ts';
import { safetyConfig } from './safety/config.ts';
import { uploadsConfig } from './uploads/config.ts';

const product = (features: Feature[]) =>
  defineProduct({ name: 'live', buffcore: '0.4.0', platforms: ['web'], locales: ['en'], features });
const profiles = { displayPrefix: 'L', settings: z.object({}) };
const realtime = defineRealtime({ path: '/v1/live/ws', messages: [], ticketSeconds: 60 });

/** Composing features (FEATURES.md): each turned-on feature adds its module, in a fixed order. */
describe('the realtime feature', () => {
  it('adds the realtime module after profiles', () => {
    const keys = buffcoreModules(product(['profiles', 'realtime']), {
      profiles,
      realtime,
    }).map((m) => m.key);
    expect(keys.slice(-2)).toEqual(['profiles', 'realtime']);
    expect(buffcoreModules(product(['realtime']), { realtime }).at(-1)?.key).toBe('realtime');
  });

  it('need the realtime configuration when on, and nothing when off', () => {
    expect(() => buffcoreModules(product(['realtime']))).toThrow(
      'The realtime feature is on: pass its configuration',
    );
    expect(buffcoreModules(product([])).map((m) => m.key)).not.toContain('realtime');
  });

  it('add the ticket and session-log routes, the two tables and the socket', () => {
    const module = buffcoreModules(product(['realtime']), { realtime }).at(-1);
    expect(module?.routes?.map(({ route }) => `${route.method} ${route.path}`)).toEqual([
      'POST /v1/realtime/sessions/:sessionId/ticket',
      'GET /v1/admin/realtime/sessions/:sessionId/log',
    ]);
    expect(module?.migrations?.map((m) => m.name)).toEqual(['0001-init']);
    expect(module?.entities).toHaveLength(2);
    expect(module?.plugin).toBeTypeOf('function');
  });

  it('keep hello, welcome and beat for BuffCore', () => {
    for (const t of ['welcome', 'beat']) {
      const taken = wsMessage(t, { text: z.string() });
      expect(() => realtimeModule({ ...realtime, messages: [taken] })).toThrow(
        'Message types "hello", "welcome" and "beat" belong to BuffCore',
      );
    }
  });
});

describe('the generation feature', () => {
  const ai = { classes: {}, profiles: {} };
  const generation = { kinds: {}, qa: { class: 'authoring', instructions: {} } };

  it('adds the generation module after ai, and it requires ai', () => {
    const modules = buffcoreModules(product(['ai', 'generation']), { ai, generation });
    expect(modules.slice(-2).map((m) => m.key)).toEqual(['ai', 'generation']);
    expect(modules.at(-1)?.requires?.modules).toEqual(['ai']);
  });

  it('needs its configuration when on, and nothing when off', () => {
    expect(() => buffcoreModules(product(['ai', 'generation']), { ai })).toThrow(
      'The generation feature is on: pass its configuration',
    );
    expect(buffcoreModules(product(['ai']), { ai }).map((m) => m.key)).not.toContain('generation');
  });

  it('gives its configuration to the app it is composed in', () => {
    const modules = buffcoreModules(product(['ai', 'generation']), { ai, generation });
    expect(generationConfig({ modules } as unknown as App)).toBe(generation);
    expect(() => generationConfig({ modules: modules.slice(0, -1) } as unknown as App)).toThrow(
      'The generation feature is not turned on',
    );
  });
});

/** v0.5's features. Until main names 0.5.0, products that turn them on pin it themselves. */
describe('the v0.5 features', () => {
  const v05 = (features: Feature[]) =>
    defineProduct({
      name: 'fam',
      buffcore: '0.5.0',
      platforms: ['web'],
      locales: ['en'],
      features,
    });
  const devices = {
    pairing: { digits: 6, minutes: 10 },
    gate: { digits: 4, tries: 3, waitSeconds: 30 },
  };
  const consent = { kinds: {}, methods: {} };
  const uploads = { kinds: {} };
  const keys = (modules: { key: string }[]) => modules.map((m) => m.key);

  it('always compose notifications and privacy in the core, and nothing else while off', () => {
    const core = keys(buffcoreModules(product([])));
    expect(core.slice(-2)).toEqual(['notifications', 'privacy']);
    for (const key of ['devices', 'consent', 'push', 'uploads']) expect(core).not.toContain(key);
  });

  it('add each turned-on feature in a fixed order; devices after profiles, and it requires it', () => {
    const modules = buffcoreModules(
      v05(['profiles', 'devices', 'consent', 'push', 'in-app-notifications', 'uploads']),
      { profiles, devices, consent, uploads },
    );
    expect(keys(modules).slice(-5)).toEqual(['profiles', 'devices', 'consent', 'push', 'uploads']);
    expect(modules.find((m) => m.key === 'devices')?.requires?.modules).toEqual(['profiles']);
  });

  it('need their configuration when on, except push and in-app notifications', () => {
    expect(() => buffcoreModules(v05(['profiles', 'devices']), { profiles })).toThrow(
      'The devices feature is on: pass its configuration (pairing, gate)',
    );
    expect(() => buffcoreModules(v05(['consent']))).toThrow(
      'The consent feature is on: pass its configuration (kinds, methods)',
    );
    expect(() => buffcoreModules(v05(['uploads']))).toThrow(
      'The uploads feature is on: pass its configuration (kinds)',
    );
    const flags = keys(buffcoreModules(v05(['push', 'in-app-notifications'])));
    expect(flags.at(-1)).toBe('push');
    expect(flags).not.toContain('in-app-notifications');
  });

  it('give their configuration to the app they are composed in', () => {
    const modules = buffcoreModules(v05(['profiles', 'devices', 'consent', 'uploads']), {
      profiles,
      devices,
      consent,
      uploads,
    });
    const app = { modules } as unknown as App;
    expect(devicesConfig(app)).toBe(devices);
    expect(consentConfig(app)).toBe(consent);
    expect(uploadsConfig(app)).toBe(uploads);
    const without = { modules: buffcoreModules(product([])) } as unknown as App;
    expect(() => devicesConfig(without)).toThrow('The devices feature is not turned on');
    expect(() => consentConfig(without)).toThrow('The consent feature is not turned on');
    expect(() => uploadsConfig(without)).toThrow('The uploads feature is not turned on');
  });

  it("keep BuffCore's finite retention defaults under the product's own days", () => {
    const app = (privacy?: PrivacyConfig) =>
      ({ modules: buffcoreModules(product([]), privacy ? { privacy } : {}) }) as unknown as App;
    expect(privacySettings(app())).toEqual({ holdDays: 7, retention: RETENTION_DEFAULTS });
    expect(privacySettings(app({ holdDays: 1 / 1440, retention: { sessionLog: 30 } }))).toEqual({
      holdDays: 1 / 1440,
      retention: { ...RETENTION_DEFAULTS, sessionLog: 30 },
    });
    expect(() => privacySettings({ modules: [] } as unknown as App)).toThrow(
      'The privacy module is not in the composition',
    );
  });
});

/** v0.6's features. Until main names 0.6.0, products that turn them on pin it themselves. */
describe('the v0.6 features', () => {
  const v06 = (features: Feature[]) =>
    defineProduct({
      name: 'ops',
      buffcore: '0.6.0',
      platforms: ['web'],
      locales: ['en'],
      features,
    });
  const ai = { classes: {}, profiles: {} };
  const automation = {
    classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'personal' },
  };
  const keys = (modules: { key: string }[]) => modules.map((m) => m.key);
  const all = ['ai', 'automation', 'analytics', 'api-keys', 'mcp-server', 'ai-gateway'] as const;

  it('add nothing while off', () => {
    const core = keys(buffcoreModules(product(['ai']), { ai }));
    for (const key of ['automation', 'analytics', 'connect', 'gateway']) {
      expect(core).not.toContain(key);
    }
  });

  it('add each turned-on feature in a fixed order, connect once for either machine door', () => {
    const modules = buffcoreModules(v06([...all]), { ai, automation, aiGateway: { class: 'x' } });
    expect(keys(modules).slice(-5)).toEqual([
      'ai',
      'automation',
      'analytics',
      'connect',
      'gateway',
    ]);
    expect(modules.find((m) => m.key === 'automation')?.requires?.modules).toEqual(['ai', 'rules']);
    expect(modules.at(-1)?.requires?.modules).toEqual(['ai', 'connect']);
    expect(keys(buffcoreModules(v06(['mcp-server']))).at(-1)).toBe('connect');
  });

  it('need their configuration when on, except analytics and the machine doors', () => {
    expect(() => buffcoreModules(v06(['ai', 'automation']), { ai })).toThrow(
      'The automation feature is on: pass its configuration (classes; playbooksDir is optional)',
    );
    expect(() => buffcoreModules(v06(['ai', 'api-keys', 'ai-gateway']), { ai })).toThrow(
      'The ai-gateway feature is on: pass its configuration (class)',
    );
    expect(keys(buffcoreModules(v06(['analytics', 'api-keys'])))).toContain('analytics');
  });

  it('give their configuration to the app, analytics its settings with their default', () => {
    const app = (features: Feature[], config = {}, settings = {}) => {
      const modules = buffcoreModules(v06(features), { ai, ...config });
      return { modules, composition: resolveComposition({ modules, settings }) } as unknown as App;
    };
    const on = app([...all], { automation, aiGateway: { class: 'x' } });
    expect(automationConfig(on)).toBe(automation);
    expect(aiGatewayConfig(on)).toEqual({ class: 'x' });
    expect(analyticsSettings(on)).toEqual({ activity: ['app_opened'] });
    expect(
      analyticsSettings(app(['analytics'], {}, { analytics: { activity: ['lesson_done'] } })),
    ).toEqual({ activity: ['lesson_done'] });
    const off = app([]);
    expect(() => automationConfig(off)).toThrow('The automation feature is not turned on');
    expect(() => analyticsSettings(off)).toThrow('Module "analytics" isn\'t composed');
    expect(() => aiGatewayConfig(off)).toThrow('The gateway feature is not turned on');
  });

  it("refuse analytics' settings anywhere but the composition, and bad ones at start", () => {
    expect(() =>
      buffcoreModules(v06(['analytics']), { analytics: { activity: ['x'] } } as never),
    ).toThrow("analytics' settings moved to the composition");
    const modules = buffcoreModules(v06(['analytics']));
    for (const activity of ['app_opened', [], [''], [1]]) {
      expect(() => resolveComposition({ modules, settings: { analytics: { activity } } })).toThrow(
        `Module "analytics"'s settings don't fit its schema (activity`,
      );
    }
    expect(() => resolveComposition({ modules, settings: { identity: { roles: [] } } })).toThrow(
      'Module "identity" has no settings: remove settings.identity from the composition.',
    );
    // Settings for a feature that's off wait unused, so turning it off needs no other edit.
    const off = resolveComposition({
      modules: buffcoreModules(v06([])),
      settings: { analytics: {} },
    });
    expect(off.unusedSettings).toEqual(['analytics']);
  });

  it("declare the gateway's purpose in the product's class for it", () => {
    const gateway = buffcoreModules(v06([...all]), {
      ai,
      automation,
      aiGateway: { class: 'open' },
    });
    expect(gateway.at(-1)?.purposes).toMatchObject([
      { key: 'ai.gateway', class: 'open', kind: 'call' },
    ]);
  });

  it("keep the inbox's report categories, and safety's paging severity, over BuffCore's defaults", () => {
    const app = (features: Feature[], config: { inbox?: InboxConfig; safety?: object } = {}) =>
      ({ modules: buffcoreModules(v06(features), config) }) as unknown as App;
    expect(inboxSettings(app([]))).toEqual(INBOX_DEFAULTS);
    expect(INBOX_DEFAULTS).toEqual({ reports: { problem: { as: 'report' } } });
    const reports = { harm: { as: 'flag', severity: 'high' } } as const;
    // A category that lands as a flag needs the safety feature, which adds the flag.
    expect(() => app([], { inbox: { reports } })).toThrow(
      'A "Report a problem" category lands as a flag: turn on the safety feature',
    );
    const on = app(['safety'], { inbox: { reports }, safety: { pageAt: 'medium' } });
    expect(inboxSettings(on)).toEqual({ reports });
    expect(safetyConfig(on).pageAt).toBe('medium');
    expect(safetyConfig(app(['safety'])).pageAt).toBe('high');
    expect(() => safetyConfig(app([]))).toThrow('The safety feature is not turned on');
    expect(() => inboxSettings({ modules: [] } as unknown as App)).toThrow(
      'The inbox module is not in the composition',
    );
  });
});
