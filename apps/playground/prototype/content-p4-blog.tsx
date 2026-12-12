// Draft P4's blog index and author page (CT17): the latest post large, the rest in a grid, the
// topics as links, newer and older pages as links, and the RSS feed in the head and the page.
import { product, siteLinks } from './content-p2-data.ts';
import { Data, mutedText, readText, titleText } from './content-p2-ui.tsx';
import { Avatar, Pages, PostTile, TopicLinks } from './content-p4-blog-parts.tsx';
import { start } from './content-p4-data.ts';
import { type Author, authors, blog, posts, topics } from './content-p4-data-blog.ts';
import { RssLink, SiteFrame } from './content-p4-frame.tsx';
import { useP4T } from './content-p4-words.ts';

export interface ContentP4BlogProps {
  phone?: boolean;
  language: string;
  /** An author's page instead of the index. */
  author?: string;
}

function Grid({ phone, children }: { phone?: boolean; children: React.ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: phone ? '1fr' : 'repeat(3, minmax(0, 1fr))',
        gap: phone ? 'var(--space-8)' : 'var(--space-10) var(--space-6)',
      }}
    >
      {children}
    </div>
  );
}

function AuthorHead({ author, count }: { author: Author; count: number }) {
  const t = useP4T();
  return (
    <header style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
      <Avatar name={author.name} big />
      <span style={{ display: 'grid', gap: 'var(--space-1)' }}>
        <h1 style={titleText}>
          <Data>{author.name}</Data>
        </h1>
        <span style={mutedText}>
          <Data>{author.role}</Data> · {t('p4.author.posts', { count })}
        </span>
      </span>
    </header>
  );
}

export function ContentP4Blog({ phone, language, author: authorId }: ContentP4BlogProps) {
  const t = useP4T();
  const author = authors.find((a) => a.id === authorId);
  const list = author ? posts.filter((p) => p.author === author.id) : posts;
  const [first, ...rest] = list;
  return (
    <SiteFrame
      phone={phone}
      language={language}
      links={siteLinks}
      cta={start.label}
      rss={t('p4.blog.rssTitle', { name: product })}
    >
      <div
        style={{
          display: 'grid',
          gap: phone ? 'var(--space-8)' : 'var(--space-12)',
          maxInlineSize: '72rem',
          marginInline: 'auto',
          paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
          paddingBlock: phone ? 'var(--space-8)' : 'var(--space-12)',
        }}
      >
        {author ? (
          <div style={{ display: 'grid', gap: 'var(--space-4)', maxInlineSize: '46rem' }}>
            <AuthorHead author={author} count={list.length} />
            <p style={readText}>
              <Data>{author.bio}</Data>
            </p>
          </div>
        ) : (
          <header style={{ display: 'grid', gap: 'var(--space-4)' }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'end',
                justifyContent: 'space-between',
                gap: 'var(--space-3)',
              }}
            >
              <div style={{ display: 'grid', gap: 'var(--space-2)', maxInlineSize: '40rem' }}>
                <h1 style={titleText}>
                  <Data>{blog.title}</Data>
                </h1>
                <p style={{ ...readText, color: 'var(--text-muted)' }}>
                  <Data>{blog.intro}</Data>
                </p>
              </div>
              <RssLink phone={phone} />
            </div>
            <TopicLinks topics={topics} phone={phone} />
          </header>
        )}
        {first && !author && <PostTile post={first} big phone={phone} />}
        <Grid phone={phone}>
          {(author ? list : rest).map((p) => (
            <PostTile key={p.id} post={p} phone={phone} />
          ))}
        </Grid>
        {!author && <Pages page={1} pages={3} phone={phone} />}
      </div>
    </SiteFrame>
  );
}
