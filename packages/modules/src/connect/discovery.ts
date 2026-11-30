import {
  describeProduct,
  listReachable,
  type ProductDescription,
} from '@buffcore/contracts/connect';
import { type App, type Ctx, findRoute, handle, has, notFound, registry } from '@buffcore/server';
import { consentConfig, listRecords } from '../consent/index.ts';
import { accountMembers, findAccount } from '../identity/index.ts';

/** An explicit link: a consent kind's name alone says nothing about a sending channel. */
export interface DiscoveryChannel {
  module: string;
  consent: string;
  /** Required for an extension's channel: its offered sending action. */
  action?: string;
}

/** Products map email/push to consent kinds; extensions declare their own sending channels. */
export const discoveryChannels = registry<DiscoveryChannel>('connect.channels', {
  check: (channel) =>
    channel.module.trim() && channel.consent.trim()
      ? undefined
      : 'name the module and consent kind',
});

/** Installed sending capabilities; provider health and actual delivery are separate reads. */
function channelsOf(app: App): ProductDescription['channels'] {
  const channels = new Map<string, ProductDescription['channels'][number]>();
  for (const [key, module] of [
    ['email', 'notifications'],
    ['push', 'push'],
  ] as const) {
    if (has(app, module)) channels.set(key, { key, module, consent: null, action: null });
  }
  for (const [key, channel] of discoveryChannels.entries(app)) {
    const module = app.composition.byKey.get(channel.module);
    if (!module) continue;
    const found = channel.action ? findRoute(app, channel.action) : undefined;
    if (channel.action && (!found?.route.action || found.module !== module.key)) continue;
    if (module.extension && !module.extension.offers?.includes(channel.action ?? '')) continue;
    if (!channel.action && !channels.has(key)) continue;
    channels.set(key, {
      key,
      module: channel.module,
      consent: channel.consent,
      action: channel.action ?? null,
    });
  }
  return [...channels.values()];
}

/** One inventory for every door, projected explicitly so settings and contact data stay private. */
export async function describe(ctx: Ctx): Promise<ProductDescription> {
  const { app } = ctx;
  const packages = app.modules.map((module) => ({
    key: module.key,
    offers: [...(module.extension?.offers ?? [])],
    uses: [...(module.extension?.uses ?? [])],
    routes: (module.routes ?? []).flatMap(({ route }) => {
      if (!route.action && route.method !== 'GET') return [];
      const key = `${module.key}.${route.name}`;
      return [
        {
          key,
          kind: route.action ? ('action' as const) : ('read' as const),
          description: route.description ?? '',
          mcp: route.mcp === true,
          closedBecause: route.closedBecause ?? null,
          offeredBy: app.modules
            .filter((m) => m.extension?.offers?.includes(key))
            .map((m) => m.key),
          usedBy: app.modules.filter((m) => m.extension?.uses?.includes(key)).map((m) => m.key),
        },
      ];
    }),
  }));
  return { packages, channels: channelsOf(app) };
}

/** Only this person's live, account-level consents; other members and profiles never opt them in. */
async function agreedKinds(ctx: Ctx, accountId: string, userId: string): Promise<Set<string>> {
  const given = new Set<string>();
  const { kinds } = consentConfig(ctx.app);
  let cursor: string | undefined;
  do {
    const page = await listRecords(ctx, accountId, { cursor, limit: 100 });
    for (const record of page.items) {
      if (
        kinds[record.kind]?.about === 'account' &&
        record.givenBy === userId &&
        record.profileId === null &&
        record.withdrawnAt === null
      ) {
        given.add(record.kind);
      }
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return given;
}

/** Read through consent's own API. No addresses, consent evidence, or consent writes escape. */
export async function reachable(ctx: Ctx, accountId: string, userId: string) {
  const account = await findAccount(ctx.em, accountId, { live: true });
  if (!account || !(await accountMembers(ctx.em, accountId)).some((m) => m.userId === userId)) {
    throw notFound();
  }
  if (!has(ctx.app, 'consent')) return { channels: [] };
  const given = await agreedKinds(ctx, accountId, userId);
  const channels = channelsOf(ctx.app)
    .filter((channel) => channel.consent !== null && given.has(channel.consent))
    .map((channel) => channel.key);
  return { channels };
}

export const discoveryRoutes = [
  handle(describeProduct, (_request, ctx) => describe(ctx)),
  handle(listReachable, ({ params }, ctx) => reachable(ctx, params.accountId, params.userId)),
];
