// Draft P4's one view for the scene list (one name, so scenes.ts's union stays small, TS2590):
// the site templates, the sections showcase, the blog index, an author and a post.
import { ContentP4Blog, type ContentP4BlogProps } from './content-p4-blog.tsx';
import { ContentP4Post, type ContentP4PostProps } from './content-p4-post.tsx';
import { ContentP4Show, type ContentP4ShowProps } from './content-p4-show.tsx';
import { ContentP4Site, type ContentP4SiteProps } from './content-p4-site.tsx';

export type ContentP4Props =
  | ({ screen: 'site' } & ContentP4SiteProps)
  | ({ screen: 'show' } & ContentP4ShowProps)
  | ({ screen: 'blog' } & ContentP4BlogProps)
  | ({ screen: 'post' } & ContentP4PostProps);

export function ContentP4(props: ContentP4Props) {
  switch (props.screen) {
    case 'site':
      return <ContentP4Site {...props} />;
    case 'show':
      return <ContentP4Show {...props} />;
    case 'blog':
      return <ContentP4Blog {...props} />;
    case 'post':
      return <ContentP4Post {...props} />;
  }
}
