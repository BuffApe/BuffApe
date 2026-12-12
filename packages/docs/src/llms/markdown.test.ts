// A doc as Markdown, pure: every block's form, plain text escaped, rich text kept with an open fence
// closed, code fenced past its own backticks, and blocks this doesn't know left out.
import type { SavedBlock } from '@buffcore/contracts/content';
import { describe, expect, it } from 'vitest';
import {
  docMarkdown,
  fenced,
  type MarkdownContext,
  plain,
  plainLine,
  rich,
  urlPart,
} from './markdown.ts';

const context: MarkdownContext = {
  label: (tone) => ({ info: 'Note', tip: 'Tip' })[tone] ?? tone,
  mediaUrl: (id) => (id === 'none' ? null : `https://docs.test/media/${id}`),
};
const block = (type: string, settings: Record<string, unknown>, version = 1): SavedBlock => ({
  type,
  version,
  settings,
});
const md = (body: SavedBlock[], summary: string | null = null) =>
  docMarkdown({ title: 'Install', summary, body }, context);

describe('plain text', () => {
  it('escapes marks, folds lines and drops control characters', () => {
    expect(plain('  a *b* _c_ `d` [e](f) <g> #h |i ~j \\k\nl\u0007 ')).toBe(
      'a \\*b\\* \\_c\\_ \\`d\\` \\[e\\](f) \\<g\\> \\#h \\|i \\~j \\\\k l',
    );
  });

  it('escapes what would start a list, a heading or a rule only where a line starts', () => {
    expect(
      ['- x', '+', '1. x', '2) x', '10 x', '---', '===', '***', '> q', '# h'].map(plainLine),
    ).toEqual([
      '\\- x',
      '\\+',
      '1\\. x',
      '2\\) x',
      '10 x',
      '\\---',
      '\\===',
      '\\*\\*\\*',
      '\\> q',
      '\\# h',
    ]);
    // Inside a line a number is just a number.
    expect(plain('1. Install')).toBe('1. Install');
  });

  it('encodes what would end a URL', () => {
    expect(urlPart('/docs/a b(c)<d>')).toBe('/docs/a%20b%28c%29%3Cd%3E');
  });
});

describe('code and rich text', () => {
  it('fences code past its longest run of backticks, with its language', () => {
    expect(fenced('a\n', 'sh')).toBe('```sh\na\n```');
    expect(fenced('x ```` y')).toBe('`````\nx ```` y\n`````');
    expect(fenced('')).toBe('```\n```');
    expect(fenced('a\r\nb')).toBe('```\na\nb\n```');
  });

  it('keeps rich text, closing a fence it leaves open', () => {
    expect(rich('**a**\r\n\r\nb')).toBe('**a**\n\nb');
    expect(rich('```\ncode\n```\nafter')).toBe('```\ncode\n```\nafter');
    expect(rich('````js\n```\nstill code')).toBe('````js\n```\nstill code\n````');
    expect(rich('~~~\nx\n```')).toBe('~~~\nx\n```\n~~~');
    expect(rich('```\nx\n``` not a close')).toBe('```\nx\n``` not a close\n```');
  });

  it('shows rich text as its page does: HTML as text, no image, a dropped link as its words', () => {
    expect(rich('<script>x</script> <!-- c --> <pre>p</pre>')).toBe(
      '\\<script>x\\</script> \\<!-- c --> \\<pre>p\\</pre>',
    );
    expect(rich('[ok](/docs/a) [web](https://x.test) [bad](javascript:alert) [d](data:x)')).toBe(
      '[ok](/docs/a) [web](https://x.test) bad d',
    );
    expect(rich('![pic](https://x.test/a.png)')).toBe('\\![pic](https://x.test/a.png)');
    // Code, in a span or a fence, is kept as written.
    expect(rich('`<b>` and ``![x](javascript:y)``')).toBe('`<b>` and ``![x](javascript:y)``');
    expect(rich('```\n<b>\n```\n<i>')).toBe('```\n<b>\n```\n\\<i>');
  });

  it('turns a script or data scheme anywhere into code, entities decoded first', () => {
    expect(rich('[bad](javascript:alert(1))')).toBe('[bad](`javascript:`alert(1))');
    expect(rich('[a]: javascript:alert(1)')).toBe('[a]: `javascript:`alert(1)');
    expect(rich('[x](JavaScript&#58;y) vbscript : z &#x64;ata&colon;w java&Tab;script:v')).toBe(
      'x `vbscript:` z `data:`w `javascript:`v',
    );
    // A word that only ends in a scheme's name, and code, are left alone.
    expect(rich('metadata: yes `javascript:x`')).toBe('metadata: yes `javascript:x`');
  });
});

describe('a doc', () => {
  it('starts with its title and summary', () => {
    expect(md([], 'Set *up*.')).toBe('# Install\n\nSet \\*up\\*.\n');
    expect(md([], '  ')).toBe('# Install\n');
    expect(md([], '---')).toBe('# Install\n\n\\---\n');
    expect(md([], '1. First')).toBe('# Install\n\n1\\. First\n');
    const numbered = docMarkdown({ title: '1. Install', summary: null, body: [] }, context);
    expect(numbered).toBe('# 1. Install\n');
    const card = block('docs.cards', { cards: [{ title: '1. Go', text: '', href: '/docs/go' }] });
    expect(md([card])).toBe('# Install\n\n- [1. Go](/docs/go)\n');
  });

  it('writes each block in its Markdown form', () => {
    const body = [
      block('paragraph', { text: 'Read **this**.' }),
      block('heading', { level: 2, text: 'Before you start' }),
      block('docs.callout', { tone: 'tip', text: 'One\n\ntwo' }),
      block('docs.callout', { tone: 'info', text: '' }),
      block('docs.steps', {
        steps: [
          { title: 'Download', text: 'Fetch it.\nThen run it.' },
          { title: 'Done', text: '' },
        ],
      }),
      block('docs.tabs', { title: 'Systems', tabs: [{ label: 'Mac', text: 'brew' }] }),
      block('heading', { level: 3, text: 'Deeper' }),
      block('docs.tabs', { tabs: [{ label: 'Linux', text: '' }] }),
      block('docs.accordion', { items: [{ title: 'Why?', text: 'Because.', open: false }] }),
      block('docs.code_group', {
        title: 'Terminal',
        files: [
          { label: 'npm', language: 'sh', code: 'npm i ```x```' },
          { label: 'Bad', language: 'not a language', code: 'x' },
        ],
      }),
      block('docs.code_group', { files: [{ label: 'One', code: 'y\n' }] }),
      block('docs.cards', {
        cards: [
          { title: 'Keys', text: 'Make *one*.', icon: 'key-round', href: '/docs/keys (old)' },
          { title: 'Plain', text: '', icon: 'info' },
        ],
      }),
      block('image', { uploadId: 'u1', alt: 'A [map]' }),
      block('docs.image', { uploadId: 'u2', alt: 'Chart', caption: 'Q*1' }),
      block('docs.image', { uploadId: 'u3', alt: 'Plain', caption: '' }),
    ];
    expect(md(body)).toBe(
      `${[
        '# Install',
        'Read **this**.',
        '## Before you start',
        '> **Tip**\n>\n> One\n>\n> two',
        '> **Note**',
        '1. **Download**\n\n   Fetch it.\n   Then run it.\n\n2. **Done**',
        '**Systems**\n\n### Mac\n\nbrew',
        '### Deeper',
        '#### Linux',
        '#### Why?\n\nBecause.',
        '**Terminal**\n\nnpm\n\n````sh\nnpm i ```x```\n````\n\nBad\n\n```\nx\n```',
        'One\n\n```\ny\n```',
        '- [Keys](/docs/keys%20%28old%29): Make \\*one\\*.\n- **Plain**',
        '![A \\[map\\]](https://docs.test/media/u1)',
        '![Chart](https://docs.test/media/u2)\n\n*Q\\*1*',
        '![Plain](https://docs.test/media/u3)',
      ].join('\n\n')}\n`,
    );
  });

  it('leaves out what the page leaves out: unknown blocks, other versions, empty text, no media', () => {
    const body = [
      block('blog.quote', { text: 'x' }),
      block('docs.callout', { tone: 'info', text: 'newer' }, 2),
      block('paragraph', { text: '   ' }),
      block('image', { uploadId: 'none', alt: 'x' }),
      block('docs.steps', { steps: 'not a list' }),
      { type: 'paragraph', version: 1 } as unknown as SavedBlock,
      block('heading', { level: 'x', text: 'Fallback level' }),
    ];
    expect(md(body)).toBe('# Install\n\n## Fallback level\n');
  });
});
