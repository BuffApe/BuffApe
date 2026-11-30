import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgentMarkdown } from './AgentMarkdown.tsx';

describe('the drawn Markdown subset', () => {
  it('renders paragraphs, emphasis, inline code, fences, lists and links', () => {
    const { container } = render(
      <AgentMarkdown
        text={
          'First **bold** and *italic* with `file.ts`.\n\nSecond paragraph.\n\n- One\n- Two\n\n1. First\n2. Next\n\n```ts\nconst x = "<b>literal</b>";\n```\n\n[Process](https://example.com/process)'
        }
      />,
    );
    expect(container.querySelectorAll('p')).toHaveLength(3);
    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(container.querySelector('em')?.textContent).toBe('italic');
    expect(container.querySelector('code')?.textContent).toBe('file.ts');
    expect(container.querySelector('pre code')?.textContent).toBe('const x = "<b>literal</b>";');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelectorAll('ol li')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Process' }).getAttribute('href')).toBe(
      'https://example.com/process',
    );
  });

  it('keeps raw HTML as text and never creates unsafe links', () => {
    const text =
      '<script>alert(1)</script> <img src=x onerror=alert(1)> <b>raw</b>\n\n[bad](javascript:alert) [data](data:text/html,bad) [host](//example.com) [slash](https://example.com\\bad)';
    const { container } = render(<AgentMarkdown text={text} />);
    expect(container.querySelector('script, img, b, a')).toBeNull();
    expect(container.textContent).toBe(text.replace('\n\n', ''));
  });

  it('keeps fenced Markdown literal, closes an unfinished fence and allows local links', () => {
    const { container, rerender } = render(
      <AgentMarkdown
        text={'[Local](/agents) [Section](#brief)\n\n```\n**literal**\n\n<script>raw</script>'}
      />,
    );
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(container.querySelector('pre')?.textContent).toBe('**literal**\n\n<script>raw</script>');
    expect(container.querySelector('strong, script')).toBeNull();
    rerender(<AgentMarkdown text={'A **bold *word***.\n\n```\n```'} />);
    expect(container.querySelector('strong')).toBeTruthy();
  });
});
