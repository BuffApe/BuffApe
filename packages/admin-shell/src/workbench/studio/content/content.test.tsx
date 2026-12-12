// The studio's Content place (CT14): no pieces yet, adding Blog (what it adds and its command to
// copy; it shows here once the change that runs it is merged), then Blog's kind,
// blocks and templates drawn as scenes, a block's live usage (zero plainly), a block's change with
// the deploy check's verdict (never green while the whole check fails), a draft from a template
// opening the console, the database not answering, and production refused.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { contentActions } from './actions.ts';
import { ContentPlace } from './ContentPlace.tsx';
import type { ContentActions, ContentAnswer, ContentBlock, ContentRead } from './types.ts';

const usage = (live: number, drafts: number) => ({ live, drafts });
const quote: ContentBlock = {
  type: 'blog.quote',
  piece: 'blog',
  version: 2,
  labelKey: 'blog.blocks.quote',
  label: 'Pull quote',
  html: '<blockquote class="bq">Ship it</blockquote>',
  usage: usage(0, 2),
};
const related: ContentBlock = {
  type: 'blog.related',
  piece: 'blog',
  version: 1,
  html: null,
  usage: usage(3, 0),
};
const heading: ContentBlock = {
  type: 'heading',
  piece: 'publish',
  version: 1,
  html: '<h2>Plan</h2>',
  usage: usage(1, 0),
};

const blogRead = (blocks: ContentBlock[] = [quote, related, heading]): ContentRead => ({
  pieces: [
    { key: 'publish', kinds: [], blocks: 1, templates: 0, usage: usage(0, 0) },
    { key: 'blog', kinds: ['post'], blocks: 2, templates: 1, usage: usage(0, 2) },
  ],
  kinds: [
    {
      kind: 'post',
      piece: 'blog',
      layout: 'blog',
      path: '/blog/<slug>',
      listed: true,
      feed: true,
      fields: [
        { name: 'title', type: 'text', need: 'required', origin: 'core' },
        { name: 'topics', type: 'list', need: 'default', default: '[]', origin: 'piece' },
        { name: 'series', type: 'text', need: 'optional', origin: 'product' },
      ],
      usage: usage(0, 2),
    },
  ],
  roles: [
    { role: 'writer', actions: ['create_record'] },
    { role: 'owner', actions: ['delete_record'] },
    { role: 'machines', actions: ['create_record'], machines: true },
  ],
  blocks,
  templates: [
    {
      key: 'blog.post',
      kind: 'post',
      piece: 'blog',
      label: 'Post',
      blocks: 2,
      html: '<h2>How we plan a week</h2>',
    },
  ],
  css: '.bq{margin:0}',
});

const answerOf = (
  content: ContentRead | null,
  installed: ContentAnswer['installed'] = [],
): ContentAnswer => ({
  installed,
  available: (['docs', 'blog', 'site', 'publish'] as const).filter(
    (p) => !installed.some((i) => i.key === p),
  ),
  branch: 'main',
  adminUrl: 'http://127.0.0.1:4301',
  content,
});

function setup(first: ContentAnswer | { error: string }, overrides: Partial<ContentActions> = {}) {
  const actions: ContentActions = {
    read: vi.fn(async () => first),
    draft: vi.fn(async () => ({ url: 'http://127.0.0.1:4301/ext/publish?record=item-1' })),
    ...overrides,
  };
  const openUrl = vi.fn();
  render(
    <LoopLocale>
      <ContentPlace product="Notes" actions={actions} openUrl={openUrl} />
    </LoopLocale>,
  );
  return { actions, openUrl };
}

const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

describe('the Content place', () => {
  it('offers the four pieces, and shows what Blog adds with its command to copy', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setup(answerOf(null));
    expect(await screen.findByText('No content pieces yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add Blog' }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText('What it adds')).toBeTruthy();
    expect(within(sheet).getByText('Posts at /blog/…, with topics and authors')).toBeTruthy();
    expect(within(sheet).getByText('pnpm ape add @buffcore/blog')).toBeTruthy();
    expect(
      within(sheet).getByText(
        'Run it in a terminal in your product’s folder, and confirm what it grants when it asks. Blog shows here once you reload this page.',
      ),
    ).toBeTruthy();
    // The studio runs nothing itself: the one action copies the exact command.
    expect(within(sheet).queryByRole('button', { name: 'Add Blog' })).toBeNull();
    await act(async () =>
      fireEvent.click(within(sheet).getByRole('button', { name: 'Copy the command' })),
    );
    expect(writeText).toHaveBeenCalledWith('pnpm ape add @buffcore/blog');
    expect(within(sheet).getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('shows Blog’s kind, its blocks drawn by their renderers with live usage, and its templates', async () => {
    const { actions, openUrl } = setup(
      answerOf(blogRead(), [
        { key: 'blog', version: '1.0.0' },
        { key: 'publish', version: '1.0.0' },
      ]),
    );
    expect(await screen.findByText('2 pieces in this product')).toBeTruthy();
    expect(screen.getByText('1 kind · 2 blocks · 1 template')).toBeTruthy();
    expect(screen.getByText('The base')).toBeTruthy();

    tab('Kinds');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('A kind from Blog, drawn in the post layout.')).toBeTruthy();
    expect(screen.getByText('Every record')).toBeTruthy();
    expect(screen.getByText('From the piece')).toBeTruthy();
    expect(screen.getByText('Yours')).toBeTruthy();
    expect(screen.getByText('Default []')).toBeTruthy();
    expect(screen.getByText('Yes: its live records, newest first')).toBeTruthy();
    expect(screen.getByText('Agents and apps · 1 action')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    tab('Blocks');
    const scene = screen.getByRole('img', { name: 'Pull quote' });
    expect(scene.shadowRoot?.querySelector('blockquote')?.textContent).toBe('Ship it');
    expect(scene.shadowRoot?.querySelector('style')?.textContent).toContain('.bq{margin:0}');
    expect(screen.getByText('Not used on any live page')).toBeTruthy();
    expect(screen.getByText('and 2 drafts')).toBeTruthy();
    expect(screen.getByText('Used on 3 live pages')).toBeTruthy();
    expect(screen.getByText('This block draws nothing with sample content.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(screen.getByRole('img', { name: 'heading' })).toBeTruthy();

    tab('Templates');
    expect(screen.getByRole('img', { name: 'Post' }).shadowRoot?.textContent).toContain(
      'How we plan a week',
    );
    expect(screen.getByRole('button', { name: 'Add Pages to use this' })).toBeTruthy();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Start a draft from this' })),
    );
    expect(actions.draft).toHaveBeenCalledWith('blog.post');
    expect(openUrl).toHaveBeenCalledWith('http://127.0.0.1:4301/ext/publish?record=item-1');
  });

  it('opens a piece’s blocks from the list, and adds what is still available', async () => {
    setup(
      answerOf(blogRead(), [
        { key: 'blog', version: null },
        { key: 'publish', version: null },
      ]),
    );
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[0] as HTMLElement);
    expect(screen.getByRole('img', { name: 'Pull quote' })).toBeTruthy();
    tab('Pieces');
    fireEvent.click(screen.getByRole('button', { name: 'Pages' }));
    expect(
      within(screen.getByRole('dialog')).getByText('pnpm ape add @buffcore/site'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a piece' }));
    expect(
      within(screen.getByRole('dialog')).getByText('pnpm ape add @buffcore/docs'),
    ).toBeTruthy();
  });

  it('shows a block’s change: records that would break, with links to the console, and checks again', async () => {
    const change = {
      from: 1,
      to: 2,
      total: 3,
      failing: 1,
      passed: false,
      checkedAt: '2026-12-10T14:20:00.000Z',
      breaking: [
        {
          itemId: 'item-9',
          path: '/blog/limits',
          state: 'draft' as const,
          problem: 'invalid_settings',
          where: 'body[2].settings.text',
          detail: 'Too big: expected string to have <=600 characters',
        },
      ],
    };
    const { actions } = setup(
      answerOf(blogRead([{ ...quote, change }]), [{ key: 'blog', version: null }]),
    );
    tab((await screen.findAllByRole('tab', { name: 'Blocks' }))[0]?.textContent ?? 'Blocks');
    expect(screen.getByText('Version 2 waits for 3 records')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText('1 record would break: the deploy would be refused')).toBeTruthy();
    expect(
      screen.getByText(
        '2 of 3 upgrade cleanly. Fix the records below, or make the upgrade handle them, then check again.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('body[2].settings.text')).toBeTruthy();
    expect(screen.getByText(/Its settings no longer fit/)).toBeTruthy();
    expect(screen.getByText('Too big: expected string to have <=600 characters')).toBeTruthy();
    expect(screen.queryByText(/invalid_settings/)).toBeNull();
    expect(screen.getByText('main')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open in the console' }).getAttribute('href')).toBe(
      'http://127.0.0.1:4301/ext/publish?record=item-9',
    );
    expect(screen.getByText('ape publish check')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check again' })));
    expect(actions.read).toHaveBeenCalledTimes(2);
    // Check again opens the product anew, so newer block code is read.
    expect(actions.read).toHaveBeenLastCalledWith(undefined);
  });

  it('says every record upgrades cleanly when none would break', async () => {
    const change = {
      from: 1,
      to: 2,
      total: 2,
      failing: 0,
      passed: true,
      checkedAt: '2026-12-10T14:20:00.000Z',
      breaking: [],
    };
    setup(answerOf(blogRead([{ ...quote, change }]), [{ key: 'blog', version: null }]));
    tab((await screen.findAllByRole('tab', { name: 'Blocks' }))[0]?.textContent ?? 'Blocks');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText('All 2 records upgrade cleanly')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open in the console' })).toBeNull();
  });

  it('never shows the clean verdict while other records refuse the deploy', async () => {
    const change = {
      from: 1,
      to: 2,
      total: 2,
      failing: 0,
      passed: false,
      checkedAt: '2026-12-10T14:20:00.000Z',
      breaking: [],
    };
    setup(answerOf(blogRead([{ ...quote, change }]), [{ key: 'blog', version: null }]));
    tab((await screen.findAllByRole('tab', { name: 'Blocks' }))[0]?.textContent ?? 'Blocks');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(
      screen.getByText(
        'This block’s records upgrade cleanly, but other records would stop the deploy',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('All 2 records upgrade cleanly')).toBeNull();
  });

  it('says the place works on development data only when the server refuses production', async () => {
    setup({ error: 'development_only' });
    expect(
      await screen.findByText('The Content place reads this computer’s development data only.'),
    ).toBeTruthy();
  });

  it('says when the database isn’t answering, and reads again on Try again', async () => {
    const read = vi
      .fn<ContentActions['read']>()
      .mockResolvedValueOnce({ error: 'unavailable' })
      .mockResolvedValue(answerOf(null));
    setup({ error: 'unavailable' }, { read });
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No content pieces yet')).toBeTruthy();
  });

  it('says why a draft couldn’t be made', async () => {
    setup(answerOf(blogRead(), [{ key: 'blog', version: null }]), {
      draft: vi.fn(async () => ({ error: 'draft_failed', message: 'template_unknown' })),
    });
    tab((await screen.findAllByRole('tab', { name: 'Templates' }))[0]?.textContent ?? 'Templates');
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Start a draft from this' })),
    );
    expect(screen.getByText('The draft couldn’t be made: template_unknown')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /dismiss|close/i }));
    await waitFor(() => expect(screen.queryByText(/couldn’t be made/)).toBeNull());
  });
});

describe('the Content place’s calls', () => {
  it('reads and posts with the studio’s headers, and returns a refusal as its error', async () => {
    const fetch = vi.fn(async (path: string) =>
      path === '/api/content/draft'
        ? new Response(JSON.stringify({ error: 'draft_failed', message: 'no' }), { status: 409 })
        : new Response(JSON.stringify({ installed: [] }), { status: 200 }),
    );
    const api = contentActions(fetch as unknown as typeof globalThis.fetch, {
      authorization: 'Bearer t',
    });
    expect(await api.read()).toEqual({ installed: [] });
    expect(await api.draft('blog.post')).toEqual({ error: 'draft_failed', message: 'no' });
    expect(fetch).toHaveBeenCalledWith('/api/content/draft', {
      method: 'POST',
      headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ template: 'blog.post' }),
    });
    const offline = contentActions((async () => Promise.reject(new Error('down'))) as never, {});
    expect(await offline.read()).toEqual({ error: 'offline' });
  });
});
