import { CONTENT_EVENTS } from '@buffcore/contracts/content';
import { defineModule } from '@buffcore/server';
import { coverageRoutes } from './coverage.ts';
import { ContentItem, ContentSet, ContentVersion } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { authenticatePreview } from './preview.ts';
import { contentPrivacy } from './privacy.ts';
import { routes } from './routes.ts';

export default defineModule({
  key: 'content',
  description:
    "Everything publishable, with versions: an item (of a kind a module declares in `contentKinds`) has one draft and one live version, and may be a language variant of another item. Drafts are grouped in sets; a set goes to review in the inbox, and publishing it puts every draft live together. Rolling a set back restores what was live before, while the set's versions are still the live ones. Signed-in people read published content in their language; preview tokens let the embedded app show a set's drafts.",
  requires: { modules: ['identity', 'inbox'] },
  entities: [ContentItem, ContentVersion, ContentSet],
  migrations,
  routes: [...routes, ...coverageRoutes],
  events: CONTENT_EVENTS,
  hooks: { 'server.authenticate': authenticatePreview },
  contributes: contentPrivacy,
  catalog: { en, es },
});
