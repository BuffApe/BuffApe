// Draft P1's one view for the scene list: it draws the screen a scene names, so the playground's
// view list grows by one name, not five (a longer list makes scenes.ts's union too large, TS2590).
import { ContentP1Editor, type ContentP1EditorProps } from './content-p1-editor.tsx';
import { ContentP1History, type ContentP1HistoryProps } from './content-p1-history.tsx';
import { ContentP1List, type ContentP1ListProps } from './content-p1-list.tsx';
import { ContentP1Media, type ContentP1MediaProps } from './content-p1-media.tsx';
import { ContentP1Nav, type ContentP1NavProps } from './content-p1-nav.tsx';

export type ContentP1Props =
  | ({ screen: 'list' } & ContentP1ListProps)
  | ({ screen: 'editor' } & ContentP1EditorProps)
  | ({ screen: 'history' } & ContentP1HistoryProps)
  | ({ screen: 'media' } & ContentP1MediaProps)
  | ({ screen: 'nav' } & ContentP1NavProps);

export function ContentP1(props: ContentP1Props) {
  switch (props.screen) {
    case 'list':
      return <ContentP1List {...props} />;
    case 'editor':
      return <ContentP1Editor {...props} />;
    case 'history':
      return <ContentP1History {...props} />;
    case 'media':
      return <ContentP1Media {...props} />;
    case 'nav':
      return <ContentP1Nav {...props} />;
  }
}
