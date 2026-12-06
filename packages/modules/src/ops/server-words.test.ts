// Words the server sends the admin console (action titles, status lines, kill-switch
// descriptions) follow the request's language: Spanish where a catalog has it, the pseudo-locales
// pseudo-localized, English with no language or an unknown one. A product's own words follow the
// same path when its catalog gives them, else they stay as declared; data is never translated.
import { ok, route } from '@buffcore/contracts';
import { APPROVAL } from '@buffcore/contracts/rules';
import { pseudoLocalize } from '@buffcore/i18n';
import { defineModule, enqueue, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiModule } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import { automationModule } from '../automation/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { InboxItem } from '../inbox/entities.ts';
import { openItem } from '../inbox/index.ts';
import { inboxModule } from '../inbox/manifest.ts';
import { requestApproval } from '../rules/index.ts';
import rules from '../rules/manifest.ts';
import { statusChecks } from './checks.ts';
import ops from './manifest.ts';

const owner = actAs({
  kind: 'operator',
  id: '01928c6e-0000-7000-8000-00000000000a',
  roles: ['owner'],
});

const lend = route({
  method: 'POST',
  path: '/v1/admin/shop/lend',
  response: ok,
  roles: ['owner'],
  name: 'lend',
  action: { risk: 'low' },
});
const ask = route({
  method: 'POST',
  path: '/v1/admin/shop/ask',
  response: ok,
  roles: ['owner'],
  name: 'ask',
});
const restock = route({
  method: 'POST',
  path: '/v1/admin/shop/restock',
  response: ok,
  roles: ['owner'],
  name: 'restock',
  action: { risk: 'low' },
});

/** The language each lend ran in. */
const seen: string[] = [];

/** A made-up product module: Spanish for some of its words, English only for others. */
const shop = defineModule({
  key: 'shop',
  description: 'A made-up shop.',
  routes: [
    // Lending keeps the request's language and hands it to a job, as real work does.
    handle(lend, async (_req, ctx) => {
      seen.push(ctx.locale);
      await enqueue(ctx, 'shop.note');
      return { ok: true };
    }),
    handle(restock, async () => ({ ok: true })),
    // Asks for a lend to be approved, as a rule that holds a call does.
    handle(ask, async (_req, ctx) => {
      await requestApproval(ctx, {
        action: 'shop.lend',
        input: { params: {}, query: {}, body: {} },
      });
      return { ok: true };
    }),
  ],
  jobs: [{ name: 'shop.note', run: async () => {} }],
  switches: {
    'shop.exports': { description: 'Data exports' },
    'shop.imports': { description: 'Data imports' },
  },
  contributes: [
    statusChecks.add({
      'shop.queue': { name: 'shop.status.queue', check: async () => ({ state: 'healthy' }) },
      'shop.tills': {
        name: 'shop.status.tills',
        // An item's name is data: a till a person named.
        check: async () => [{ key: 'front', name: 'Mia’s till', state: 'healthy' }],
      },
    }),
  ],
  catalog: {
    en: {
      'shop.name': 'Shop',
      'shop.actions.lend': 'Lend a book',
      'shop.actions.restock': 'Restock the shelves',
      'shop.status.queue': 'Queue',
      'shop.status.tills': 'Tills',
      'shop.switches.shop.exports': 'Data exports',
    },
    es: {
      'shop.name': 'Tienda',
      'shop.actions.lend': 'Prestar un libro',
      'shop.status.queue': 'Cola',
      'shop.status.tills': 'Cajas',
      'shop.switches.shop.exports': 'Exportaciones de datos',
    },
  },
});

const APPS_EN = 'The apps: off puts them in maintenance mode; the admin console keeps working.';
const xa = (text: string) => pseudoLocalize(text, 'en-XA');

describe('server-supplied words in the request’s language', () => {
  let t: TestApp;

  /** The three kinds of words, read as the console reads them, in one language. */
  async function words(language?: string) {
    const headers = { ...owner, ...(language ? { 'accept-language': language } : {}) };
    const get = async (url: string) => (await t.server.inject({ url, headers })).json();
    const titles = (await get('/v1/admin/rules')).items as { action: string; title: string }[];
    const status = await get('/v1/admin/ops/status');
    const switches = (await get('/v1/admin/ops/switches')).items as {
      key: string;
      description: string;
    }[];
    const module = (status.modules as { key: string; name: string; lines: unknown[] }[]).find(
      (m) => m.key === 'shop',
    );
    const lines = (module?.lines ?? []) as { key: string; name: string }[];
    return {
      title: (action: string) => titles.find((r) => r.action === action)?.title,
      module: module?.name,
      line: (key: string) => lines.find((l) => l.key === key)?.name,
      switch: (key: string) => switches.find((s) => s.key === key)?.description,
    };
  }

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        audit,
        inboxModule(),
        rules,
        ops,
        // Automation › AI drafts, the screen an approval waits on.
        aiModule({ classes: { internal: { providers: ['anthropic'] } }, profiles: {} }),
        automationModule({
          classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
        }),
        shop,
      ],
    });
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  it('arrive in Spanish when the request asks for it', async () => {
    const es = await words('es-MX,es;q=0.9,en;q=0.5');
    expect(es.title('shop.lend')).toBe('Prestar un libro');
    expect(es.title('ops.switch_off')).toBe('Apagar un interruptor de emergencia');
    expect(es.module).toBe('Tienda');
    expect(es.line('shop.queue')).toBe('Cola');
    expect(es.switch('apps')).toBe(
      'Las apps: apagadas, quedan en modo de mantenimiento; la consola de administración sigue funcionando.',
    );
    expect(es.switch('shop.exports')).toBe('Exportaciones de datos');
  });

  it('arrive pseudo-localized in en-XA, so a pseudo-locale audit sees them', async () => {
    const pseudo = await words('en-XA');
    expect(pseudo.title('shop.lend')).toBe(xa('Lend a book'));
    expect(pseudo.module).toBe(xa('Shop'));
    expect(pseudo.line('shop.queue')).toBe(xa('Queue'));
    expect(pseudo.switch('apps')).toBe(xa(APPS_EN));
    expect(pseudo.switch('shop.exports')).toBe(xa('Data exports'));
  });

  it('arrive in English with no language or an unknown one', async () => {
    for (const language of [undefined, 'tlh', '*']) {
      const en = await words(language);
      expect(en.title('shop.lend')).toBe('Lend a book');
      expect(en.module).toBe('Shop');
      expect(en.line('shop.queue')).toBe('Queue');
      expect(en.switch('apps')).toBe(APPS_EN);
      expect(en.switch('shop.exports')).toBe('Data exports');
    }
  });

  it('keep a product’s words it gives no translation for as declared, in English', async () => {
    for (const language of ['es', 'en-XA']) {
      const other = await words(language);
      expect(other.title('shop.restock')).toBe(
        language === 'es' ? 'Restock the shelves' : xa('Restock the shelves'),
      );
      expect(other.switch('shop.imports')).toBe('Data imports');
    }
  });

  it('never translate data: a status item keeps the name it was given', async () => {
    for (const language of ['es', 'en-XA', undefined]) {
      expect((await words(language)).line('shop.tills.front')).toBe('Mia’s till');
    }
  });

  it('never store a pseudo-locale: the request keeps its real language for rows and jobs', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/shop/lend',
      headers: { ...owner, 'accept-language': 'en-XA' },
    });
    expect(res.statusCode).toBe(200);
    expect(seen).toEqual(['en']);
    const jobs = await t.app.orm.em
      .fork()
      .execute("select locale from buffcore_jobs where name = 'shop.note'");
    expect(jobs).toEqual([{ locale: 'en' }]);
  });

  it('read an approval’s subject in the reader’s language, from its action', async () => {
    const { id } = await openItem(t.app.ctx(), {
      kind: APPROVAL,
      subject: 'Lend a book',
      ref: 'shop.lend',
      detail: { action: 'shop.lend' },
    });
    const read = async (language: string) =>
      (
        await t.server.inject({
          url: `/v1/admin/inbox/${id}`,
          headers: { ...owner, 'accept-language': language },
        })
      ).json().subject;
    expect(await read('es')).toBe('Prestar un libro');
    expect(await read('en-XA')).toBe(xa('Lend a book'));
    const list = await t.server.inject({
      url: '/v1/admin/inbox',
      headers: { ...owner, 'accept-language': 'es' },
    });
    const listed = (list.json().items as { id: string; subject: string }[]).find(
      (i) => i.id === id,
    );
    expect(listed?.subject).toBe('Prestar un libro');
  });

  it('store an approval asked for in en-XA with its plain-English subject', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/shop/ask',
      headers: { ...owner, 'accept-language': 'en-XA' },
    });
    expect(res.statusCode).toBe(200);
    const items = await t.app.orm.em.fork().find(InboxItem, { ref: 'action:shop.lend' });
    expect(items.map((i) => i.subject)).toEqual(['Lend a book']);
  });
});
