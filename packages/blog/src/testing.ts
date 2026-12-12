// Test-only: a product in English, Spanish and Arabic with publish and the blog, a source standing
// in for the theme and the media library (every upload has a URL except `NO_URL`), and helpers to
// make authors (operators, and a person who isn't one) and posts.

import { defineProduct } from '@buffcore/config';
import type { SavedBlock } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { seedPerson } from '@buffcore/modules/identity';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import publish, { createRecord, publishRecord, renderSources, shareTags } from '@buffcore/publish';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { POST_KIND } from './kind.ts';
import blog from './server.ts';

export { owner };

const product = defineProduct({
  name: 'Mossgate',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es', 'ar'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
    blog: { package: '@buffcore/blog', reads: ['contact'], hosts: [] },
  },
});

/** An upload with no public URL yet. */
export const NO_URL = '01900000-0000-7000-8000-000000000000';
export const UPLOAD = '01900000-0000-7000-8000-000000000001';

/** A post with this title gets a share-tags source that fails. */
export const BROKEN_SHARE = 'Broken share';

const mediaUrl = (id: string) => (id === NO_URL ? null : `/media/${id}`);

const site = defineModule({
  key: 'site',
  description: 'Test-only: the theme and media URLs the theme and CT12 provide.',
  contributes: [
    renderSources.add({
      site: {
        themeCss: () => ':root{--surface-page:#fff}',
        mediaUrl,
        // Publish's share tags, except a post titled `BROKEN_SHARE`, whose source fails.
        shareTags: async (ctx, page) => {
          if (page.record?.title === BROKEN_SHARE) throw new Error('share tags failed');
          return page.record ? shareTags(ctx, { ...page, record: page.record }, mediaUrl) : null;
        },
      },
    }),
  ],
});

/** The product with publish and the blog. */
export function createApp(): Promise<TestApp> {
  return createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, blog, site],
  });
}

let people = 0;

/** A person who writes posts: an operator (`operator`) or not; returns their user ID. */
export async function author(t: TestApp, name: string, operator = true): Promise<string> {
  people += 1;
  const id = `01930000-0000-7000-8000-${String(people).padStart(12, '0')}`;
  const em = t.app.orm.em.fork();
  await seedPerson(em, t.app, { id, name, email: `person${people}@example.test`, locale: 'en' });
  if (operator) {
    await em.execute(
      `insert into operators (user_id, roles, status, created_at) values (?, '{writer}', 'active', now())`,
      [id],
    );
  }
  return id;
}

export interface PostInput {
  title?: string;
  summary?: string;
  locale?: string;
  sourceItemId?: string;
  fields?: Record<string, unknown>;
  body?: SavedBlock[];
}

export const ctxOf = (t: TestApp) => t.app.ctx({ actor: owner });

/** Save a post's first draft as the Owner. */
export const savePost = (t: TestApp, path: string, more: PostInput = {}) =>
  createRecord(ctxOf(t), {
    kind: POST_KIND,
    locale: more.locale ?? 'en',
    ...(more.sourceItemId ? { sourceItemId: more.sourceItemId } : {}),
    content: {
      title: more.title ?? `Title of ${path}`,
      path,
      ...(more.summary ? { summary: more.summary } : {}),
      fields: more.fields ?? {},
      body: more.body ?? [para('Some words to read.')],
    },
  });

/** Save and publish a post; returns its item ID. */
export async function livePost(t: TestApp, path: string, more: PostInput = {}): Promise<string> {
  const made = await savePost(t, path, more);
  await publishRecord(ctxOf(t), made.itemId, {
    versionId: made.versionId,
    revision: made.revision as string,
  });
  return made.itemId;
}

export const para = (text: string): SavedBlock => ({
  type: 'paragraph',
  version: 1,
  settings: { text },
});
