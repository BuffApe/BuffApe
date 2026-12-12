// Draft P2's one view for the scene list: it draws the layout a scene names, so the playground's
// view list grows by one name (a longer list makes scenes.ts's union too large, TS2590).
import { ContentP2Docs, type ContentP2DocsProps } from './content-p2-docs.tsx';
import { ContentP2Missing, type ContentP2MissingProps } from './content-p2-missing.tsx';
import { ContentP2Page, type ContentP2PageProps } from './content-p2-page.tsx';
import { ContentP2Post, type ContentP2PostProps } from './content-p2-post.tsx';
import { ContentP2Show, type ContentP2ShowProps } from './content-p2-show.tsx';

export type ContentP2Props =
  | ({ screen: 'docs' } & ContentP2DocsProps)
  | ({ screen: 'post' } & ContentP2PostProps)
  | ({ screen: 'page' } & ContentP2PageProps)
  | ({ screen: 'show' } & ContentP2ShowProps)
  | ({ screen: 'missing' } & ContentP2MissingProps);

export function ContentP2(props: ContentP2Props) {
  switch (props.screen) {
    case 'docs':
      return <ContentP2Docs {...props} />;
    case 'post':
      return <ContentP2Post {...props} />;
    case 'page':
      return <ContentP2Page {...props} />;
    case 'show':
      return <ContentP2Show {...props} />;
    case 'missing':
      return <ContentP2Missing {...props} />;
  }
}
