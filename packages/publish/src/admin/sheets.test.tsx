// @vitest-environment jsdom
// The sheets over the editor and the library, used as a person uses them: scheduling (never in the
// past), asking an editor, choosing an image with its alt text (and a failed upload's reason), and
// one medium's alt text, where it is used, and removing it; and settings' labels.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { humanize, labelOf } from './editor/SettingsPanel.tsx';
import { AskEditorSheet, instantOf, ScheduleSheet } from './editor/sheets.tsx';
import en from './i18n/en.ts';
import type { MediaRow } from './media/contract.ts';
import { MediaPicker, MediumSheet } from './media/sheets.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const translator = createI18n({ catalogs: [adminCatalog, { en }], locale: 'en' });
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
});
function mount(ui: ReactNode) {
  const el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
  act(() => root?.render(<I18nProvider translator={translator}>{ui}</I18nProvider>));
  return document.body;
}
const field = <E extends Element>(label: string) => {
  const labels = [...document.querySelectorAll('label')];
  const id = (
    labels.find((l) => l.textContent?.trim() === label) ??
    labels.find((l) => l.textContent?.includes(label))
  )?.htmlFor;
  return document.getElementById(id ?? 'none') as unknown as E;
};
const button = (name: string) =>
  [...document.querySelectorAll('button')]
    .filter((b) => b.textContent?.includes(name))
    .at(-1) as HTMLButtonElement;
const click = (target: Element) =>
  act(() => void target.dispatchEvent(new MouseEvent('click', { bubbles: true })));
function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const ID = '01900000-0000-7000-8000-0000000000';
const medium = (n: number, alt: string, count = 0): MediaRow => ({
  uploadId: `${ID}e${n}`,
  alt,
  decorative: false,
  title: `photo-${n}.png`,
  type: 'image/png',
  status: 'ready',
  size: 1,
  createdAt: '2026-12-09T09:05:00Z',
  usedBy: { count, records: [] },
});

describe('schedule', () => {
  it('reads a day and a time in the browser’s zone, or nothing', () => {
    expect(instantOf('2030-01-02', '9:30')?.getHours()).toBe(9);
    expect(instantOf('2030-01-02', 'soon')).toBeNull();
    expect(instantOf('tomorrow', '09:00')).toBeNull();
    expect(instantOf('2030-02-31', '25:99')).toBeNull();
  });

  it('schedules tomorrow at nine, and never a time already past', () => {
    const onSchedule = vi.fn();
    mount(<ScheduleSheet onSchedule={onSchedule} onClose={vi.fn()} />);
    expect(document.body.textContent).toContain('Your time zone');
    click(button('Schedule'));
    expect((onSchedule.mock.calls[0] as [Date])[0].getHours()).toBe(9);
    type(field<HTMLInputElement>('Day'), '2020-01-01');
    expect(button('Schedule').disabled).toBe(true);
    type(field<HTMLInputElement>('Time'), 'later');
    expect(button('Schedule').disabled).toBe(true);
  });

  it('asks an editor with an optional note', () => {
    const onSend = vi.fn();
    mount(<AskEditorSheet onSend={onSend} onClose={vi.fn()} />);
    type(field<HTMLTextAreaElement>('Note (optional)'), '  Please look.  ');
    click(button('Send'));
    expect(onSend).toHaveBeenCalledWith('Please look.');
  });
});

describe('the media sheets', () => {
  it('chooses an image, its alt text, and shows a failed upload’s reason', () => {
    const onUse = vi.fn();
    const onUpload = vi.fn();
    mount(
      <MediaPicker
        media={[medium(1, 'A cat'), medium(2, '')]}
        onUse={onUse}
        onUpload={onUpload}
        failed="The file is too big."
        onClose={vi.fn()}
      />,
    );
    expect(document.body.textContent).toContain('The upload didn’t work: The file is too big.');
    expect(button('Use image').disabled).toBe(true);
    click(button('photo-2.png'));
    type(field<HTMLInputElement>('Alt text'), 'A dog');
    type(field<HTMLInputElement>('Search media'), 'photo');
    click(button('Use image'));
    expect(onUse).toHaveBeenCalledWith(`${ID}e2`, 'A dog');
    click(button('Upload'));
    expect(onUpload).toHaveBeenCalled();
  });

  it('keeps the current picture and its alt text', () => {
    const onUse = vi.fn();
    mount(
      <MediaPicker
        media={[medium(1, 'A cat')]}
        current={`${ID}e1`}
        onUse={onUse}
        onUpload={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    click(button('Use image'));
    expect(onUse).toHaveBeenCalledWith(`${ID}e1`, 'A cat');
  });

  it('saves a medium’s alt text, says where it is used, and removes it', () => {
    const calls = { save: vi.fn(), remove: vi.fn() };
    mount(
      <MediumSheet
        item={{
          ...medium(1, '', 2),
          usedBy: {
            count: 1,
            records: [
              {
                itemId: `${ID}a1`,
                kind: 'page',
                locale: 'en',
                title: 'Used',
                path: '/docs/used',
                versions: ['live' as const],
              },
            ],
          },
        }}
        onSave={calls.save}
        onRemove={calls.remove}
        inUse={['/docs/a', '/docs/b']}
        canRemove
        onClose={vi.fn()}
      />,
    );
    expect(document.body.textContent).toContain('/docs/a');
    expect(document.body.textContent).toContain('/docs/used');
    type(field<HTMLInputElement>('Alt text'), 'A square');
    click(button('Save'));
    click(button('Remove'));
    expect(calls.save).toHaveBeenCalledWith('A square');
    expect(calls.remove).toHaveBeenCalled();
  });
});

describe('settings labels', () => {
  it('reads a field’s title or description, else its name', () => {
    expect(humanize('ctaLabel')).toBe('Cta label');
    expect(humanize('cta_label')).toBe('Cta label');
    expect(labelOf('x', { title: 'Button text' })).toBe('Button text');
    expect(labelOf('x', { description: 'Shown on the button' })).toBe('Shown on the button');
  });
});
