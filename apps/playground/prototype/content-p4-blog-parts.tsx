// Draft P4's blog parts (CT17): a post's card, its byline, the topic links and the pages links.
// Every control is a link, so the index filters and pages without JavaScript.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { control, Data, hairline, labelText, mutedText, strongText } from './content-p2-ui.tsx';
import type { Author, PostCard, Topic } from './content-p4-data-blog.ts';
import { cardTitle, DrawnCover, Picture } from './content-p4-ui.tsx';
import { useP4T, usePageLanguage } from './content-p4-words.ts';

export function useDate() {
  const language = usePageLanguage();
  const day = new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' });
  return (iso: string) => day.format(new Date(iso));
}

export function Avatar({ name, big }: { name: string; big?: boolean }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'grid',
        placeItems: 'center',
        flex: 'none',
        inlineSize: big ? 'var(--control-xl)' : 'var(--control-lg)',
        blockSize: big ? 'var(--control-xl)' : 'var(--control-lg)',
        borderRadius: 'var(--radius-pill)',
        background: 'var(--brand-tint-strong)',
        color: 'var(--brand-ink)',
        ...strongText,
      }}
    >
      <Data>{name.slice(0, 1)}</Data>
    </span>
  );
}

/** The author (a link to their page), the date and the reading time. */
export function Byline({
  author,
  date,
  minutes,
}: {
  author: Author;
  date: string;
  minutes: number;
}) {
  const t = useP4T();
  const day = useDate();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
      <Avatar name={author.name} />
      <span style={{ display: 'grid' }}>
        <a href="#top" style={{ ...strongText, color: 'var(--text-strong)' }}>
          <Data>{author.name}</Data>
        </a>
        <span style={mutedText}>
          <time dateTime={date}>{day(date)}</time> · {t('p4.blog.minutes', { minutes })}
        </span>
      </span>
    </div>
  );
}

export function Cover({ post, ratio }: { post: PostCard; ratio?: string }) {
  return post.cover ? (
    <Picture image={post.cover} ratio={ratio ?? '2 / 1'} />
  ) : (
    <DrawnCover look={post.look} ratio={ratio} />
  );
}

/** A post in a list: its cover, first topic, title, summary and date. */
export function PostTile({ post, big, phone }: { post: PostCard; big?: boolean; phone?: boolean }) {
  const day = useDate();
  const wide = big && !phone;
  return (
    <a
      href="#top"
      style={{
        display: 'grid',
        gridTemplateColumns: wide ? 'minmax(0, 3fr) minmax(0, 2fr)' : '1fr',
        alignItems: wide ? 'center' : 'start',
        alignContent: 'start',
        gap: wide ? 'var(--space-8)' : 'var(--space-4)',
        textDecoration: 'none',
        color: 'inherit',
      }}
    >
      <Cover post={post} ratio={wide ? '16 / 9' : '3 / 2'} />
      <span style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <span style={{ ...labelText, color: 'var(--brand-ink)' }}>
          <Data>{post.topics[0]}</Data>
        </span>
        <span
          style={
            wide
              ? {
                  ...cardTitle,
                  fontSize: 'var(--font-size-heading-2)',
                  lineHeight: 'var(--line-height-heading-2)',
                }
              : cardTitle
          }
        >
          <Data>{post.title}</Data>
        </span>
        <span style={mutedText}>
          <Data>{post.summary}</Data>
        </span>
        <time dateTime={post.date} style={{ ...mutedText, marginBlockStart: 'var(--space-1)' }}>
          {day(post.date)}
        </time>
      </span>
    </a>
  );
}

/** The topics as links; the open one is marked. "All" is the index itself. */
export function TopicLinks({
  topics,
  active,
  phone,
}: {
  topics: readonly Topic[];
  active?: string;
  phone?: boolean;
}) {
  const t = useP4T();
  const pill = (on: boolean) => ({
    ...control(phone),
    minBlockSize: 'var(--target)',
    paddingInline: 'var(--space-4)',
    borderRadius: 'var(--radius-pill)',
    border: hairline,
    background: on ? 'var(--brand-tint)' : 'var(--surface-page)',
    color: on ? 'var(--brand-ink)' : 'var(--text-body)',
    fontWeight: on ? 'var(--weight-semibold)' : 'var(--weight-medium)',
  });
  return (
    <nav
      aria-label={t('p4.blog.topics')}
      style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}
    >
      <a href="/blog" aria-current={active ? undefined : 'page'} style={pill(!active)}>
        {t('p4.blog.all')}
      </a>
      {topics.map((topic) => (
        <a
          key={topic.id}
          href="#top"
          aria-current={topic.id === active ? 'page' : undefined}
          style={pill(topic.id === active)}
        >
          <Data>{topic.label}</Data>
        </a>
      ))}
    </nav>
  );
}

/** Newer and older pages as links, and where the reader is. */
export function Pages({ page, pages, phone }: { page: number; pages: number; phone?: boolean }) {
  const t = useP4T();
  const link = {
    ...control(phone),
    minBlockSize: 'var(--target)',
    minInlineSize: 'var(--target)',
    border: 'var(--border-width-control) solid var(--border-control)',
    background: 'var(--surface-panel)',
    color: 'var(--text-strong)',
  };
  return (
    <nav
      aria-label={t('p4.blog.pages')}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 'var(--space-3)',
        paddingBlockStart: 'var(--space-6)',
        borderBlockStart: hairline,
      }}
    >
      {page > 1 ? (
        <a href="#top" rel="prev" aria-label={phone ? t('p4.blog.newer') : undefined} style={link}>
          <Icon name="chevron-left" size="var(--icon-sm)" />
          {!phone && t('p4.blog.newer')}
        </a>
      ) : (
        <span aria-hidden style={{ inlineSize: 'var(--target)' }} />
      )}
      <span style={mutedText}>{t('p4.blog.page', { page, pages })}</span>
      {page < pages ? (
        <a href="#top" rel="next" aria-label={phone ? t('p4.blog.older') : undefined} style={link}>
          {!phone && t('p4.blog.older')}
          <Icon name="chevron-right" size="var(--icon-sm)" />
        </a>
      ) : (
        <span aria-hidden style={{ inlineSize: 'var(--target)' }} />
      )}
    </nav>
  );
}
