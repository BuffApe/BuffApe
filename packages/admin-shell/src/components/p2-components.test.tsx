// SparkBars, Markdown and a ConfirmDialog with a choice in it: the pieces Analytics, Playbooks and
// the `apps` switch added to the system (v0.6, version P2).
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderIn } from '../test/helpers.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { Markdown, markdownBlocks } from './Markdown.tsx';
import { SparkBars } from './SparkBars.tsx';

describe('SparkBars', () => {
  it('reads out each bar, scales to the highest and marks the last', () => {
    const { container } = render(
      <SparkBars
        label="People active each day"
        bars={[
          { key: 'a', value: 2, text: 'Mon: 2' },
          { key: 'b', value: 0, text: 'Tue: 0' },
          { key: 'c', value: 4, text: 'Wed: 4' },
        ]}
      />,
    );
    const chart = screen.getByRole('figure', { name: 'People active each day' });
    expect(within(chart).getAllByRole('listitem')).toHaveLength(3);
    expect(within(chart).getByText('Tue: 0')).toBeTruthy();
    const bars = [...container.querySelectorAll<HTMLElement>('li > span[aria-hidden]')];
    expect(bars.map((b) => b.style.height)).toEqual(['50%', '0%', '100%']);
    expect(bars[2]?.style.background).toBe('var(--brand-ink)');
  });

  it('draws nothing tall when every bar is zero', () => {
    const { container } = render(
      <SparkBars label="None" bars={[{ key: 'a', value: 0, text: '0' }]} />,
    );
    expect(container.querySelector<HTMLElement>('li > span[aria-hidden]')?.style.height).toBe(
      '0px',
    );
  });
});

describe('Markdown', () => {
  const source = `# Support

How replies are written.
Two lines, one paragraph.

## Replying

- Reply in the member's language.
* **Never** promise a date.

Close it when done.`;

  it('reads headings, paragraphs and lists', () => {
    expect(markdownBlocks(source)).toEqual([
      { kind: 'heading', level: 1, text: 'Support' },
      { kind: 'paragraph', text: 'How replies are written. Two lines, one paragraph.' },
      { kind: 'heading', level: 2, text: 'Replying' },
      { kind: 'list', items: ["Reply in the member's language.", '**Never** promise a date.'] },
      { kind: 'paragraph', text: 'Close it when done.' },
    ]);
  });

  it('reads + items as a list and wraps a long heading', () => {
    expect(markdownBlocks('+ One\n+ Two')).toEqual([{ kind: 'list', items: ['One', 'Two'] }]);
    const long = 'x'.repeat(200);
    render(<Markdown source={`# ${long}\n\n### ${long}`} size="read" />);
    for (const heading of screen.getAllByRole('heading'))
      expect(heading.style.overflowWrap).toBe('anywhere');
  });

  it('shows them as text, bold as bold, and never as HTML', () => {
    const { container } = render(
      <Markdown source={`${source}\n\n<script>alert(1)</script> <b>x</b>`} />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Support' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Replying' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(container.querySelector('strong')?.textContent).toBe('Never');
    expect(container.querySelector('script, b')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });
});

describe('ConfirmDialog with a choice', () => {
  it('shows the choice under what changes, before the undo', () => {
    renderIn(
      <ConfirmDialog
        title="Switch off the apps?"
        changes={['The notice shows.']}
        undo="Switch them back on."
        ok="Switch off"
        onOk={() => {}}
        onCancel={() => {}}
      >
        <span>Back by</span>
      </ConfirmDialog>,
    );
    const text = screen.getByRole('dialog').textContent ?? '';
    expect(text.indexOf('The notice shows.')).toBeLessThan(text.indexOf('Back by'));
    expect(text.indexOf('Back by')).toBeLessThan(text.indexOf('Switch them back on.'));
  });
});
