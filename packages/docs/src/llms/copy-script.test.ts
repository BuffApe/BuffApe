// @vitest-environment jsdom
// The copy menu in a browser's DOM: "Copy page" and "Copy as Markdown" fetch the page's `.md` and
// put it on the clipboard, saying so; a refusal says so; without a clipboard the link opens the
// `.md`; Esc and a click outside close the menu.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { COPY_SCRIPT } from './copy-script.ts';

/** The menu as `copyMenu` draws it (its markup is checked on a real page in `llms.test.ts`). */
const MENU = `<div class="dc-copy" data-copied="copied" data-failed="failed"><a class="pp-control dc-copy-main" href="/docs/install.md" data-copy-md><span class="dc-copy-label">button</span></a><details class="dc-copy-more"><summary class="pp-control" aria-label="more">v</summary><div class="dc-copy-menu"><a class="dc-copy-item" href="/docs/install.md" data-copy-md><span>markdown</span></a><a class="dc-copy-item" href="/docs/install.md"><span>view</span></a></div></details><span class="dc-copy-status" role="status" aria-live="polite"></span></div>`;

const written: string[] = [];
let answer: () => Promise<unknown> = async () => ({ ok: true, text: async () => '# Install\n' });
const fetched: string[] = [];
const wait = () => new Promise((r) => setTimeout(r, 10));
const $ = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const click = (target: Element, init: MouseEventInit = {}) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

beforeAll(() => {
  document.body.innerHTML = `<main>${MENU}<p id="away">Elsewhere</p></main>`;
  vi.stubGlobal('fetch', (url: string) => {
    fetched.push(url);
    return answer();
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void written.push(text) },
  });
  new Function(COPY_SCRIPT)();
});
afterEach(() => {
  written.length = 0;
  fetched.length = 0;
});

describe('the copy menu script', () => {
  it('copies the page’s Markdown and says so in the button, then goes back', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const main = $('.dc-copy-main');
    expect(click(main).defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetched).toEqual(['http://localhost:3000/docs/install.md']);
    expect(written).toEqual(['# Install\n']);
    expect($('.dc-copy-label').textContent).toBe('copied');
    expect($('.dc-copy-status').textContent).toBe('copied');
    await vi.advanceTimersByTimeAsync(2000);
    expect($('.dc-copy-label').textContent).toBe('button');
    expect($('.dc-copy-status').textContent).toBe('');
    vi.useRealTimers();
  });

  it('copies from the menu and closes it', async () => {
    const more = $<HTMLDetailsElement>('.dc-copy-more');
    more.open = true;
    click($('.dc-copy-item[data-copy-md]'));
    await wait();
    expect(written).toEqual(['# Install\n']);
    expect(more.open).toBe(false);
    // Focus goes back to the menu's button.
    expect(document.activeElement).toBe($('.dc-copy-main'));
  });

  it('writes one ClipboardItem inside the click where the browser has one (Safari, iOS)', async () => {
    const items: Record<string, Promise<Blob>>[] = [];
    class Item {
      data: Record<string, Promise<Blob>>;
      constructor(data: Record<string, Promise<Blob>>) {
        this.data = data;
      }
    }
    vi.stubGlobal('ClipboardItem', Item);
    const clipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: clipboard.writeText,
        write: async (list: Item[]) => {
          items.push(...list.map((i) => i.data));
          await Promise.all(list.map((i) => i.data['text/plain']));
        },
      },
    });
    click($('.dc-copy-main'));
    // The item is written at once, its text the fetch still running.
    expect(items).toHaveLength(1);
    const blob = (await items[0]?.['text/plain']) as Blob;
    expect([blob.type, await blob.text()]).toEqual(['text/plain', '# Install\n']);
    expect(written).toEqual([]);
    await wait();
    expect($('.dc-copy-status').textContent).toBe('copied');
    answer = async () => ({ ok: false, status: 500 });
    click($('.dc-copy-main'));
    await wait();
    expect($('.dc-copy-status').textContent).toBe('failed');
    answer = async () => ({ ok: true, text: async () => '# Install\n' });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
    vi.stubGlobal('ClipboardItem', undefined);
  });

  it('says under the button when the page refuses, leaving its label', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answer = async () => ({ ok: false, status: 404 });
    click($('.dc-copy-main'));
    await vi.advanceTimersByTimeAsync(0);
    expect($('.dc-copy-label').textContent).toBe('button');
    expect($('.dc-copy-status').textContent).toBe('failed');
    expect($('.dc-copy').classList.contains('dc-copy-failed')).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect($('.dc-copy-status').textContent).toBe('');
    expect($('.dc-copy').classList.contains('dc-copy-failed')).toBe(false);
    answer = async () => ({ ok: true, text: async () => 'x' });
    vi.useRealTimers();
  });

  it('lets the view link and a modified click open the .md', () => {
    const view = document.querySelectorAll('.dc-copy-item')[1] as HTMLElement;
    expect(click(view).defaultPrevented).toBe(false);
    expect(click($('.dc-copy-main'), { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(fetched).toEqual([]);
  });

  it('opens the .md when there is no clipboard', () => {
    const clipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    expect(click($('.dc-copy-main')).defaultPrevented).toBe(false);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
  });

  it('closes on Esc, giving focus back, and on a click outside', () => {
    const more = $<HTMLDetailsElement>('.dc-copy-more');
    more.open = true;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(more.open).toBe(false);
    expect(document.activeElement).toBe(more.querySelector('summary'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    more.open = true;
    click($('#away'));
    expect(more.open).toBe(false);
  });
});
