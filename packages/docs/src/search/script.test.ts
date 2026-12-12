// @vitest-environment jsdom
// The Ctrl K dialog's script in a browser's DOM: Ctrl K, `/`, the box's submit and a click open
// it; typing asks the JSON endpoint; results are text and `<mark>`, never HTML; the arrows move,
// Enter opens, Tab stays inside, Esc and a click outside close it and give focus back.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SEARCH_SCRIPT } from './script.ts';

const WORDS = {
  json: '/docs/search.json',
  locale: 'en',
  label: 'Search the docs',
  move: 'to move',
  open: 'to open',
  close: 'to close',
  enter: 'Enter',
  cancel: 'Cancel',
  error: 'Search is down.',
};

const XSS = '<img src=x onerror=alert(1)>';
const RESULTS = {
  summary: '3 results',
  results: [
    {
      title: [{ text: 'Webhooks', match: true }],
      path: '/docs/webhooks',
      locale: 'en',
      section: 'Guides',
      snippet: [{ text: 'A ' }, { text: 'webhook', match: true }, { text: ' tells.' }],
    },
    { title: [{ text: XSS }], path: '/docs/unsafe', locale: 'en', section: 'Guides', snippet: [] },
    { title: [{ text: 'Keys' }], path: '/docs/api/keys', locale: 'es', section: 'API' },
    { title: [{ text: 'Elsewhere' }], path: '//elsewhere.test/x', locale: 'en', section: 'API' },
  ],
};

let answer: () => Promise<unknown> = async () => ({ ok: true, json: async () => RESULTS });
const fetched: string[] = [];
const wait = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const key = (target: EventTarget, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const $ = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const overlay = () => $('.dc-search');
const input = () => $<HTMLInputElement>('.dc-search-input');
const options = () => [...document.querySelectorAll<HTMLAnchorElement>('[role="option"]')];
const selected = () => options().findIndex((o) => o.getAttribute('aria-selected') === 'true');
const type = async (text: string) => {
  input().value = text;
  input().dispatchEvent(new Event('input', { bubbles: true }));
  await wait();
};

function load(data: Record<string, string> | null) {
  const tag = document.createElement('script');
  for (const [name, value] of Object.entries(data ?? {})) tag.dataset[name] = value;
  Object.defineProperty(document, 'currentScript', {
    configurable: true,
    get: () => (data ? tag : null),
  });
  new Function(SEARCH_SCRIPT)();
}

describe('the Ctrl K dialog', () => {
  beforeAll(() => {
    document.body.innerHTML =
      '<a id="before" href="/x">x</a><form class="pp-search" role="search" method="get" action="/docs/search"><input type="search" name="q"></form><form class="pp-search"></form>';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        fetched.push(url);
        return answer();
      }),
    );
    load(null); // No tag (or no endpoint): nothing happens.
    load(WORDS);
  });
  afterAll(() => vi.unstubAllGlobals());

  it('adds the key hint to the box, and opens on Ctrl K as a modal dialog', () => {
    expect($('form.pp-search').textContent).toBe('Ctrl K');
    expect(overlay()).toBeNull();
    $<HTMLAnchorElement>('#before').focus();
    expect(key(document, { key: 'k', ctrlKey: true })).toBe(false);
    const dialog = $('[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Search the docs');
    expect(overlay().hidden).toBe(false);
    expect(document.activeElement).toBe(input());
    expect($('.dc-search-foot').textContent).toBe('↑↓to moveEnterto openEscto close');
    // Ctrl K again keeps it open.
    key(document, { key: 'K', metaKey: true });
    expect(overlay().hidden).toBe(false);
  });

  it('asks the endpoint as the reader types and shows results as text, grouped', async () => {
    await type('webhook');
    expect(fetched.at(-1)).toBe('/docs/search.json?q=webhook&locale=en');
    expect($('.dc-search-status').textContent).toBe('3 results');
    const groups = [...document.querySelectorAll('[role="group"]')].map((g) => g.textContent);
    expect(groups[0]?.startsWith('GuidesWebhooksA webhook tells.')).toBe(true);
    expect(groups[1]).toBe('APIKeys');
    expect([...document.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      'Webhooks',
      'webhook',
    ]);
    // A title holding markup is text; a path to another host is left out.
    expect(document.querySelector('.dc-search img')).toBeNull();
    expect(options()[1]?.textContent).toBe(XSS);
    expect(options().map((o) => o.getAttribute('href'))).toEqual([
      '/docs/webhooks',
      '/docs/unsafe',
      '/docs/api/keys',
    ]);
    expect(options()[2]?.getAttribute('lang')).toBe('es');
    expect(selected()).toBe(0);
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
  });

  it('moves with the arrows, wraps, follows the mouse, and opens with Enter', () => {
    key(input(), { key: 'ArrowDown' });
    expect(selected()).toBe(1);
    key(input(), { key: 'ArrowUp' });
    key(input(), { key: 'ArrowUp' });
    expect(selected()).toBe(2);
    key(input(), { key: 'ArrowDown' });
    expect(selected()).toBe(0);
    options()[1]?.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(selected()).toBe(1);
    const opened: string[] = [];
    options()[1]?.addEventListener('click', (e) => {
      e.preventDefault();
      opened.push((e.target as HTMLAnchorElement).getAttribute('href') as string);
    });
    key(input(), { key: 'Enter' });
    expect(opened).toEqual(['/docs/unsafe']);
    // Keys the dialog doesn't use pass by.
    expect(key(input(), { key: 'a' })).toBe(true);
  });

  it('keeps focus inside with Tab and Shift Tab', () => {
    const close = $('.dc-search-close');
    input().focus();
    key(input(), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(close);
    key(close, { key: 'Tab' });
    expect(document.activeElement).toBe(input());
    key(input(), { key: 'Tab' });
    expect(document.activeElement).toBe(options()[0]);
    key(options()[0] as HTMLElement, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(input());
  });

  it('keeps Esc and Tab working after a click inside, wherever focus went', () => {
    expect($('[role="dialog"]').getAttribute('tabindex')).toBe('-1');
    $('.dc-search-status').click();
    expect(document.activeElement).toBe(input());
    // A click on a result is the link's own: focus isn't moved.
    options()[0]?.addEventListener('click', (e) => e.preventDefault());
    options()[0]?.focus();
    options()[0]?.click();
    expect(document.activeElement).toBe(options()[0]);
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    key(document.body, { key: 'Tab' });
    expect(document.activeElement).toBe(input());
    (document.activeElement as HTMLElement).blur();
    key(document.body, { key: 'Escape' });
    expect(overlay().hidden).toBe(true);
    // Closed, the document's keys are its own again.
    expect(key(document.body, { key: 'Escape' })).toBe(true);
    key(document, { key: 'k', ctrlKey: true });
    expect(overlay().hidden).toBe(false);
  });

  it('closes on Esc and gives focus back to what had it', () => {
    key(input(), { key: 'Escape' });
    expect(overlay().hidden).toBe(true);
    expect(document.documentElement.classList.contains('dc-search-open')).toBe(false);
    expect(document.activeElement).toBe($('#before'));
    $<HTMLButtonElement>('.dc-search-close').click(); // Closing again does nothing.
    expect(overlay().hidden).toBe(true);
  });

  it('opens on / outside a text field, and from the box with its words', async () => {
    const field = $<HTMLInputElement>('form.pp-search input');
    field.focus();
    expect(key(field, { key: '/' })).toBe(true);
    expect(overlay().hidden).toBe(true);
    expect(key(document.body, { key: '/' })).toBe(false);
    expect(overlay().hidden).toBe(false);
    $('.dc-search-close').click();
    field.value = 'keys';
    $('form.pp-search').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(input().value).toBe('keys');
    await wait(0);
    expect(fetched.at(-1)).toBe('/docs/search.json?q=keys&locale=en');
    overlay().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(overlay().hidden).toBe(true);
    field.click();
    expect(overlay().hidden).toBe(false);
  });

  it('says when nothing matches or search fails, and ignores a cancelled ask', async () => {
    answer = async () => ({ ok: true, json: async () => ({ summary: 'No docs match.' }) });
    await type('zzz');
    expect([$('.dc-search-status').textContent, options().length]).toEqual(['No docs match.', 0]);
    expect(key(input(), { key: 'ArrowDown' })).toBe(true);
    key(input(), { key: 'Enter' });
    // A refusal shows its own words; one without them, or unreadable, the generic error.
    answer = async () => ({
      ok: false,
      status: 429,
      json: async () => ({ error: 'rate_limited', summary: 'Too many searches from here.' }),
    });
    await type('limited');
    expect($('.dc-search-status').textContent).toBe('Too many searches from here.');
    answer = async () => ({
      ok: false,
      status: 503,
      json: async () => Promise.reject(new Error('x')),
    });
    await type('busy');
    expect($('.dc-search-status').textContent).toBe('Search is down.');
    answer = async () => ({ ok: false, status: 500 });
    await type('down');
    expect($('.dc-search-status').textContent).toBe('Search is down.');
    answer = async () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    };
    await type('again');
    expect($('.dc-search-status').textContent).toBe('Search is down.');
    await type('  ');
    expect($('.dc-search-status').textContent).toBe('');
  });
});
