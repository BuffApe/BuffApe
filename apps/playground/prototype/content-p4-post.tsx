// Draft P4's post page (CT17), built on P2's: the topics as links over the title, the byline with
// the author's page, the cover (the owner's picture, or one the theme draws), the body, the
// topics again and the next post; the feed is in the head and the footer. The same layout reads right to left.
import { Body } from './content-p2-blocks.tsx';
import { product, siteLinks } from './content-p2-data.ts';
import {
  Data,
  hairline,
  headingText,
  labelText,
  mutedText,
  readText,
  titleText,
} from './content-p2-ui.tsx';
import { Byline, Cover, useDate } from './content-p4-blog-parts.tsx';
import { start } from './content-p4-data.ts';
import { arAuthor, arCta, arFooter, arLinks, arPost } from './content-p4-data-ar.ts';
import {
  type Author,
  authorOf,
  type FullPost,
  nextOf,
  type PostCard,
  withCover,
  withoutCover,
} from './content-p4-data-blog.ts';
import { SiteFrame } from './content-p4-frame.tsx';
import { useP4T } from './content-p4-words.ts';

export interface ContentP4PostProps {
  phone?: boolean;
  language: string;
  post: 'cover' | 'plain' | 'ar';
}

function topicLink(label: string) {
  return (
    <a
      key={label}
      href="#top"
      style={{
        ...labelText,
        display: 'inline-flex',
        alignItems: 'center',
        minBlockSize: 'var(--target)',
        paddingInline: 'var(--space-4)',
        borderRadius: 'var(--radius-pill)',
        border: hairline,
        color: 'var(--text-body)',
        textDecoration: 'none',
      }}
    >
      <Data>{label}</Data>
    </a>
  );
}

function Article({
  post,
  author,
  next,
  phone,
}: {
  post: FullPost;
  author: Author;
  /** The next post; a language with one post has none. */
  next?: PostCard;
  phone?: boolean;
}) {
  const t = useP4T();
  const day = useDate();
  return (
    <article
      style={{
        display: 'grid',
        gap: 'var(--space-8)',
        maxInlineSize: '46rem',
        marginInline: 'auto',
        paddingBlock: phone ? 'var(--space-6)' : 'var(--space-12)',
        paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
      }}
    >
      <header style={{ display: 'grid', gap: 'var(--space-4)' }}>
        <a href="#top" style={{ ...labelText, color: 'var(--text-link)', textDecoration: 'none' }}>
          {t('p4.blog.allPosts')}
        </a>
        <h1 style={titleText}>
          <Data>{post.title}</Data>
        </h1>
        <p style={{ ...readText, color: 'var(--text-muted)' }}>
          <Data>{post.summary}</Data>
        </p>
        <Byline author={author} date={post.date} minutes={post.minutes} />
      </header>
      <Cover post={post} />
      <Body blocks={post.body} phone={phone} />
      <section
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)' }}
      >
        <h2 style={{ ...labelText, margin: 0 }}>{t('p4.blog.topics')}</h2>
        {post.topics.map(topicLink)}
      </section>
      {next ? (
        <a
          href="#top"
          style={{
            display: 'grid',
            gap: 'var(--space-2)',
            padding: 'var(--space-5)',
            border: hairline,
            borderRadius: 'var(--radius-lg)',
            background: 'var(--surface-panel)',
            textDecoration: 'none',
          }}
        >
          <span style={labelText}>{t('p4.blog.next')}</span>
          <span style={{ ...headingText, color: 'var(--text-link)' }}>
            <Data>{next.title}</Data>
          </span>
          <span style={mutedText}>
            <Data>{next.summary}</Data> · <time dateTime={next.date}>{day(next.date)}</time>
          </span>
        </a>
      ) : null}
    </article>
  );
}

export function ContentP4Post({ phone, language, post }: ContentP4PostProps) {
  const t = useP4T();
  if (post === 'ar')
    return (
      <SiteFrame
        phone={phone}
        language="ar"
        own="ar"
        links={arLinks}
        footer={arFooter}
        cta={arCta}
        rss={t('p4.blog.rssTitle', { name: product })}
      >
        <Article
          post={arPost}
          author={{
            id: 'ar',
            name: arAuthor.name,
            role: arAuthor.role,
            bio: '',
            path: arAuthor.path,
          }}
          phone={phone}
        />
      </SiteFrame>
    );
  const shown = post === 'cover' ? withCover : withoutCover;
  return (
    <SiteFrame
      phone={phone}
      language={language}
      links={siteLinks}
      cta={start.label}
      rss={t('p4.blog.rssTitle', { name: product })}
    >
      <Article post={shown} author={authorOf(shown.author)} next={nextOf(shown)} phone={phone} />
    </SiteFrame>
  );
}
