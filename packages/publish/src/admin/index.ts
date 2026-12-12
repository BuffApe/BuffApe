// `@buffcore/publish/admin`: Content in the console, after the product's sections: the pages of
// every record kind with the block editor and history, the media library, and the navigation
// (editors). Writers and editors open them; the routes decide what each may do.
import { defineAdminExtension } from '@buffcore/admin-shell';
import { CONTENT_ACTIONS } from '@buffcore/contracts/content';
import { ContentScreen } from './ContentScreen.tsx';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { adminLanguages } from './i18n/lang/index.ts';
import { MediaScreen } from './media/MediaScreen.tsx';
import { NavScreen } from './nav/NavScreen.tsx';

export { toBlocks, toDoc } from './editor/convert.ts';
export { EditorView, type EditorViewProps } from './editor/EditorView.tsx';
export { ListView, type ListViewProps } from './editor/ListView.tsx';
export { HistoryView, type HistoryViewProps } from './history/HistoryView.tsx';
export { MediaView, type MediaViewProps } from './media/MediaView.tsx';
export { NavView, type NavViewProps } from './nav/NavView.tsx';

export const catalog = { en, es };

export default defineAdminExtension({
  key: 'publish',
  sections: [
    {
      key: 'publish',
      label: 'publish.admin.rail',
      items: [
        {
          key: 'records',
          path: '/ext/publish',
          label: 'publish.admin.rail.records',
          icon: 'file-text',
          roles: CONTENT_ACTIONS.list_records.roles,
          screen: ContentScreen,
        },
        {
          key: 'media',
          path: '/ext/publish/media',
          label: 'publish.admin.rail.media',
          icon: 'layers',
          roles: CONTENT_ACTIONS.list_media.roles,
          screen: MediaScreen,
        },
        {
          key: 'navigation',
          path: '/ext/publish/navigation',
          label: 'publish.admin.rail.nav',
          icon: 'menu',
          roles: CONTENT_ACTIONS.update_navigation.roles,
          screen: NavScreen,
        },
      ],
    },
  ],
  catalog,
  languages: adminLanguages,
});
