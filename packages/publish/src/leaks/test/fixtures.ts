// Test-only: the records the leak test reads (`app.ts` has the product and the words). For each
// kind (doc, post, page) and language: a live record with a newer draft, a draft, a scheduled
// draft, a record taken down and one deleted, and the docs home with a newer draft. For pages
// also: a campaign not started and one ended, a live English page whose live Spanish translation
// is such a campaign, and a live page moved to a new path with a start ahead. Every text a reader
// must not see holds a marker; `reveal` says which outputs show one once the drafts go live.

import { seedPerson } from '@buffcore/modules/identity';
import { drainJobs, owner, type TestApp } from '@buffcore/modules/testing';
import type { Actor } from '@buffcore/server';
import { authorHandle, topicSlug } from '../../../../blog/src/server.ts';
import { deleteRecord } from '../../access/actions.ts';
import { updateNavigation } from '../../nav/store.ts';
import { publishRecord, unpublishRecord } from '../../records/publish.ts';
import { scheduleRecord } from '../../records/schedule.ts';
import { getRecord } from '../../records/status.ts';
import { createRecord, updateRecord } from '../../records/write.ts';
import { uploadMedium } from '../../seo/test-app.ts';
import {
  content,
  gateWords,
  type Hidden,
  hiddenWords,
  KINDS,
  LOCALES,
  type Locale,
  type Short,
  served,
  shown,
  type Use,
  type Words,
} from './app.ts';

export { owner };

/** Part IDs that show a marker once `publishDrafts` has run (the self-test's controls). */
export interface Reveal {
  /** Page paths: a record's page, its old path's 301, a list. */
  pages: Set<string>;
  /** Page paths with a record's share tags. */
  records: Set<string>;
  /** Page paths with structured data (a post's article, a doc's breadcrumb). */
  structured: Set<string>;
  /** Doc paths, for `.md` and the docs tools. */
  docs: Set<string>;
  /** `<locale> <kind>/<key>`, for content's read. */
  keys: Set<string>;
}

export interface Seeded {
  /** Every record's path, in both languages' forms. */
  paths: string[];
  /** The docs' paths in their language's form. */
  docPaths: string[];
  /** Every record's `<kind>/<key>`. */
  contentKeys: string[];
  topics: string[];
  authors: string[];
  uploads: { live: string; hidden: string; campaign: string };
  /** Records whose draft holds markers: the self-test publishes them. */
  drafts: string[];
  writers: [Actor, Actor];
  reveal: Reveal;
}

const PEOPLE = {
  shownAuthor: ['01940000-0000-7000-8000-000000000001', 'Okseen Author'],
  hiddenAuthor: ['01940000-0000-7000-8000-000000000002', 'Zzleakauthor Person'],
  writer1: ['01940000-0000-7000-8000-000000000003', 'First Writer'],
  writer2: ['01940000-0000-7000-8000-000000000004', 'Second Writer'],
} as const;

async function operators(t: TestApp): Promise<void> {
  const em = t.app.orm.em.fork();
  for (const [key, [id, name]] of Object.entries(PEOPLE)) {
    await seedPerson(em, t.app, { id, name, email: `${key}@example.test`, locale: 'en' });
    await em.execute(
      `insert into operators (user_id, roles, status, created_at) values (?, '{writer}', 'active', now())`,
      [id],
    );
  }
}

const writer = (id: string): Actor => ({ kind: 'operator', id, roles: ['writer'] });
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const both = (path: string) => LOCALES.map((locale) => served(locale, path));
type Draft = { itemId: string; versionId: string; revision: string | null };

/** Seed every record; returns what the collectors ask for. */
export async function seed(t: TestApp): Promise<Seeded> {
  const ctx = () => t.app.ctx({ actor: owner });
  await operators(t);
  const ids = {
    live: await uploadMedium(t),
    hidden: await uploadMedium(t),
    campaign: await uploadMedium(t),
  };
  const [shownAuthor, hiddenAuthor] = [PEOPLE.shownAuthor, PEOPLE.hiddenAuthor];
  const reveal: Reveal = {
    ...{ pages: new Set(), records: new Set(), structured: new Set() },
    ...{ docs: new Set(), keys: new Set() },
  };
  const out: Seeded = {
    ...{ paths: [], docPaths: [], contentKeys: [], topics: [], drafts: [], uploads: ids, reveal },
    authors: [shownAuthor, hiddenAuthor].map(([id, name]) => authorHandle(id, name)),
    writers: [writer(PEOPLE.writer1[0]), writer(PEOPLE.writer2[0])],
  };
  const shownUse = { upload: ids.live, author: shownAuthor[0] };
  const hiddenUse = { upload: ids.hidden, author: hiddenAuthor[0] };
  const gatedUse = (campaign: Record<string, string>, source?: string): Use => ({
    ...{ upload: ids.campaign, author: hiddenAuthor[0], campaign },
    ...(source ? { source } : {}),
  });

  const track = (short: Short, locale: Locale, path: string, w: Words) => {
    out.paths.push(...both(path));
    if (short === 'doc') out.docPaths.push(served(locale, path));
    if (short === 'post') out.topics.push(topicSlug(w('topic')));
  };
  async function make(short: Short, locale: Locale, w: Words, use: Use) {
    const made = await createRecord(ctx(), {
      kind: KINDS[short].kind,
      locale,
      ...(use.source ? { sourceItemId: use.source } : {}),
      content: content(short, w, use),
    });
    track(short, locale, made.content.path, w);
    out.contentKeys.push(`${made.kind}/${made.key}`);
    return made;
  }
  const live = async (made: Draft) => {
    const { itemId, versionId, revision } = made;
    await publishRecord(ctx(), itemId, { versionId, revision: `${revision}` });
    return itemId;
  };
  const redraft = (itemId: string, short: Short, w: Words, use: Use) =>
    updateRecord(ctx(), itemId, {
      content: content(short, w, use),
      baseVersionId: null,
      revision: null,
    });
  /** What a marked draft shows once published: its page (an English one in Spanish too). */
  const reveals = (
    short: Short,
    made: { kind: string; key: string; locale: string },
    path: string,
    w: Words,
  ) => {
    for (const page of made.locale === 'en' ? both(path) : [served(made.locale, path)]) {
      reveal.pages.add(page);
      reveal.records.add(page);
      if (short !== 'page' && path !== '/docs') reveal.structured.add(page);
    }
    if (short === 'doc') reveal.docs.add(served(made.locale, path));
    if (short === 'post')
      reveal.pages.add(served(made.locale, `/blog/topics/${topicSlug(w('topic'))}`));
    reveal.keys.add(`${made.locale} ${made.kind}/${made.key}`);
  };

  const pages: Record<string, string> = {};
  const gone: { itemId: string; path: string }[] = [];
  for (const short of Object.keys(KINDS) as Short[]) {
    for (const locale of LOCALES) {
      const hidden = (state: Hidden | 'home') => hiddenWords(short, locale, state);
      const control = await make(short, locale, shown(short, locale), shownUse);
      await live(control);
      if (short === 'doc') {
        // The docs home, so every doc carries a breadcrumb; its newer draft makes `/docs.md` count.
        const home = (field: string) => shown(short, locale)(`home${field}`);
        const made = await make(short, locale, home, { ...shownUse, path: '/docs' });
        await live(made);
        await redraft(made.itemId, short, hidden('home'), { ...hiddenUse, path: '/docs' });
        reveals(short, made, '/docs', hidden('home'));
        out.drafts.push(made.itemId);
      }
      const newer = await redraft(control.itemId, short, hidden('newer'), hiddenUse);
      track(short, locale, newer.content.path, hidden('newer'));
      reveals(short, control, newer.content.path, hidden('newer'));
      // Once the newer draft goes live, the old path's 301 names the new one.
      reveal.pages.add(served(locale, control.content.path));
      if (short === 'doc') reveal.docs.add(served(locale, control.content.path));
      const draft = await make(short, locale, hidden('draft'), hiddenUse);
      reveals(short, draft, draft.content.path, hidden('draft'));
      const sched = await make(short, locale, hidden('sched'), hiddenUse);
      reveals(short, sched, sched.content.path, hidden('sched'));
      await scheduleRecord(ctx(), sched.itemId, {
        versionId: sched.versionId,
        revision: `${sched.revision}`,
        publishAt: at(1),
      });
      out.drafts.push(control.itemId, draft.itemId, sched.itemId);
      const down = await live(await make(short, locale, hidden('down'), hiddenUse));
      await unpublishRecord(ctx(), down);
      const deleted = await make(short, locale, hidden('gone'), hiddenUse);
      gone.push({ itemId: await live(deleted), path: deleted.content.path });
      if (short !== 'page') continue;
      Object.assign(pages, { [`${locale}live`]: control.itemId, [`${locale}draft`]: draft.itemId });
      Object.assign(pages, { [`${locale}down`]: down, [`${locale}gone`]: deleted.itemId });
      const afterEnd = `/${shown('page', locale)('path')}`;
      const campaigns = {
        soon: { campaignStart: at(2) },
        ended: { campaignStart: at(-2), campaignEnd: at(-1), afterEnd },
      };
      for (const [state, campaign] of Object.entries(campaigns)) {
        const made = await make(short, locale, gateWords(locale, state), gatedUse(campaign));
        pages[`${locale}${state}`] = await live(made);
        if (locale === 'es') continue;
        // A live English page whose live Spanish translation is outside its dates.
        const words = (field: string) => shown('page', 'en')(`trans${state}${field}`);
        const original = await live(await make(short, 'en', words, shownUse));
        await live(
          await make(short, 'es', gateWords('es', `trans${state}`), gatedUse(campaign, original)),
        );
      }
      // A live page moved to a new path, live again there with a start ahead.
      const moving = (field: string) => shown('page', locale)(`moved${field}`);
      const moved = await live(await make(short, locale, moving, shownUse));
      const next = await redraft(
        moved,
        short,
        gateWords(locale, 'moved'),
        gatedUse(campaigns.soon),
      );
      track(short, locale, next.content.path, gateWords(locale, 'moved'));
      await live(next);
    }
  }
  reveal.pages.add('/blog').add('/es/blog');
  for (const page of both(`/blog/authors/${out.authors[1]}`)) reveal.pages.add(page);
  await menus(t, pages);
  for (const { itemId, path } of gone) await deleteRecord(ctx(), itemId, { confirmPath: path });
  await drainJobs(t.app);
  return out;
}

/** The top menu in each language: a live page's link, and one to each page a reader can't see. */
async function menus(t: TestApp, pages: Record<string, string>): Promise<void> {
  for (const locale of LOCALES) {
    const link = (state: string, label: string) => ({
      label,
      itemId: pages[`${locale}${state}`] as string,
    });
    const hidden = ['draft', 'down', 'gone'].map((state) =>
      link(state, `zzleakmenu${locale}${state}`),
    );
    const gated = ['soon', 'ended'].map((state) => link(state, `zzgatemenu${locale}${state}`));
    await updateNavigation(t.app.ctx({ actor: owner }), {
      key: 'top',
      locale,
      revision: null,
      navigation: { links: [link('live', `okseenmenu${locale}`), ...hidden, ...gated] },
    });
  }
}

/** Publish every draft that holds markers, as an editor would: the self-test's leak. */
export async function publishDrafts(t: TestApp, seeded: Seeded): Promise<void> {
  const ctx = t.app.ctx({ actor: owner });
  for (const itemId of seeded.drafts) {
    const record = await getRecord(t.app, t.app.orm.em.fork(), itemId);
    await publishRecord(ctx, itemId, {
      versionId: record.versionId,
      revision: `${record.revision}`,
    });
  }
  await drainJobs(t.app);
}
