import { ok, route } from '@buffcore/contracts';
import type { App, Ctx } from '@buffcore/server';
import { defineExtension, defineModule, handle, resolveComposition } from '@buffcore/server';
import { expect, it, describe as suite } from 'vitest';
import playground from '../../../../apps/playground/src/app.ts';
import { describe, discoveryChannels } from './discovery.ts';
import { connectModule } from './manifest.ts';
import { toolOf } from './mcp-tools.ts';

function context(modules = playground.modules, product = playground.product): Ctx {
  const composition = resolveComposition({
    modules,
    product: {
      ...product,
      extensions: {
        ...product.extensions,
        courier: { package: '@test/courier' },
        reader: { package: '@test/reader' },
      },
    },
  });
  return { app: { modules: composition.modules, composition, product } as App } as Ctx;
}

const send = route({
  method: 'POST',
  path: '/v1/ext/courier/send',
  name: 'send',
  carries: [],
  response: ok,
  action: { risk: 'high' },
  mcp: true,
  description: 'Send a message through the courier channel after its action rules allow it.',
});
const courier = defineExtension({
  key: 'courier',
  description: 'A synthetic sending extension.',
  offers: ['courier.send'],
  routes: [handle(send, async () => ({ ok: true as const }))],
  contributes: [
    discoveryChannels.add({
      'courier.message': {
        module: 'courier',
        consent: 'courier_updates',
        action: 'courier.send',
        ...{ address: 'private@example.test', phone: '+15555550123' },
      },
    }),
  ],
});
const reader = defineExtension({
  key: 'reader',
  description: 'A synthetic consumer.',
  uses: ['courier.send'],
});

suite('product discovery inventory', () => {
  it('lists the playground packages, routes with AI descriptions, and installed email and push', async () => {
    const ctx = context();
    const result = await describe(ctx);
    expect(result.packages.map((m) => m.key)).toEqual(ctx.app.modules.map((m) => m.key));
    expect(result.channels).toEqual([
      { key: 'email', module: 'notifications', consent: 'intake_email', action: null },
      { key: 'push', module: 'push', consent: null, action: null },
    ]);
    const notes = result.packages.find((m) => m.key === 'notes');
    expect(notes?.routes.length).toBeGreaterThan(0);
    for (const module of result.packages) {
      for (const found of module.routes) {
        const source = ctx.app.composition.actions.get(found.key)?.route;
        expect(found.description, found.key).toBe(source?.description);
        expect(found.description.length, found.key).toBeGreaterThanOrEqual(40);
        expect(found.kind).toBe(source?.action ? 'action' : 'read');
      }
    }
    for (const name of ['describe_product', 'list_reachable']) {
      const found = ctx.app.composition.actions.get(`connect.${name}`);
      expect(found).toBeDefined();
      if (!found) throw new Error('missing discovery route');
      const tool = toolOf(found);
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.description).toBe(found?.route.description);
    }
  });

  it('lists offers, uses and the extension sending channel without exposing grants or handlers', async () => {
    const ctx = context([connectModule(), courier, reader]);
    const result = await describe(ctx);
    expect(result.packages.find((m) => m.key === 'courier')).toEqual({
      key: 'courier',
      offers: ['courier.send'],
      uses: [],
      routes: [
        {
          key: 'courier.send',
          kind: 'action',
          description: send.description,
          mcp: true,
          closedBecause: null,
          offeredBy: ['courier'],
          usedBy: ['reader'],
        },
      ],
    });
    expect(result.packages.find((m) => m.key === 'reader')?.uses).toEqual(['courier.send']);
    expect(result.channels).toEqual([
      {
        key: 'courier.message',
        module: 'courier',
        consent: 'courier_updates',
        action: 'courier.send',
      },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/hosts|handlers|settings|secrets|@|\+1555/);
  });

  it('omits absent packages and unavailable sending actions; plain reads are not senders', async () => {
    const read = route({ method: 'GET', path: '/v1/read', name: 'read', response: ok });
    const declarations = defineModule({
      key: 'example',
      description: 'Synthetic channel declarations.',
      routes: [handle(read, async () => ({ ok: true as const }))],
      contributes: [
        discoveryChannels.add({
          absent: { module: 'absent', consent: 'email' },
          unbound: { module: 'example', consent: 'email' },
          missing: { module: 'example', consent: 'email', action: 'example.missing' },
          read: { module: 'example', consent: 'email', action: 'example.read' },
          wrong: { module: 'example', consent: 'email', action: 'courier.send' },
        }),
      ],
    });
    expect((await describe(context([connectModule(), declarations]))).channels).toEqual([]);
    const notOffered = { ...courier, extension: { reads: [], hosts: [], offers: [] } };
    expect((await describe(context([connectModule(), notOffered]))).channels).toEqual([]);
    expect((await describe(context([connectModule()]))).channels).toEqual([]);
  });

  it('refuses channel declarations without a module or a consent kind at composition time', () => {
    for (const channel of [
      { module: '', consent: 'email' },
      { module: 'example', consent: '' },
    ]) {
      const bad = defineModule({
        key: 'example',
        description: 'Bad channel.',
        contributes: [discoveryChannels.add({ example: channel })],
      });
      expect(() => context([connectModule(), bad])).toThrow(/module and consent kind/);
    }
  });
});
