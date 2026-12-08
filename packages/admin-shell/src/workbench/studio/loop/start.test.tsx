// The start page, Not this project, and the app icon card: pure views, so props in and callbacks out.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { readableText } from '../../../test/helpers.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { AppIconCard } from './AppIconCard.tsx';
import { IconPlaceholder, iconLetter, readableOn } from './IconPlaceholder.tsx';
import { iconProblem, pngSize } from './icon-check.ts';
import { NotThisCard } from './NotThisCard.tsx';
import { StartPage } from './StartPage.tsx';

afterEach(cleanup);

const renderIn = (ui: React.ReactElement, locale = 'en') => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], pseudo: true, locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};

/** A PNG header with the given size, padded to `bytes` long. */
function png(width: number, height: number, bytes = 64): Uint8Array {
  const out = new Uint8Array(bytes);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(out.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return out;
}
const file = (bytes: Uint8Array, type = 'image/png') =>
  new File([bytes as BlobPart], 'icon.png', { type });
const choose = (f: File) =>
  fireEvent.change(screen.getByTestId('icon-file'), { target: { files: [f] } });

describe('the start page', () => {
  it('needs an idea before it starts, and says so', () => {
    const onStart = vi.fn();
    renderIn(<StartPage name="Notes" level="guide" onStart={onStart} />);
    const go = screen.getByRole('button', { name: 'Start the brief' });
    expect(go).toHaveProperty('disabled', true);
    expect(screen.getByText('Write a sentence to start.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: /Your idea/ }), {
      target: { value: '   ' },
    });
    expect(go).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByRole('textbox', { name: /Your idea/ }), {
      target: { value: 'A quiet place to write' },
    });
    expect(go).toHaveProperty('disabled', false);
    expect(screen.queryByText('Write a sentence to start.')).toBeNull();
  });

  it('opens the name and the involvement in place, one at a time', () => {
    renderIn(<StartPage name="Notes" level="guide" onLevel={() => {}} />);
    const name = screen.getByRole('button', { name: 'Name: Notes' });
    const level = screen.getByRole('button', { name: 'Involvement: You drive' });
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    fireEvent.click(name);
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
    expect(name.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(level);
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(screen.getAllByRole('button', { pressed: true }).length).toBe(1);
    fireEvent.click(level);
    expect(screen.queryByRole('button', { pressed: true })).toBeNull();
  });

  it('sends the idea, and the name only when it changed', () => {
    const onStart = vi.fn();
    renderIn(<StartPage name="Notes" level="auto" onStart={onStart} />);
    const idea = screen.getByRole('textbox', { name: /Your idea/ });
    fireEvent.change(idea, { target: { value: '  A quiet place  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start the brief' }));
    expect(onStart).toHaveBeenLastCalledWith('A quiet place', undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Name: Notes' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Quiet Notes' },
    });
    expect(screen.getByRole('button', { name: 'Name: Quiet Notes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start the brief' }));
    expect(onStart).toHaveBeenLastCalledWith('A quiet place', 'Quiet Notes');
  });

  it('says phone apps, the icon and the code can wait, in English and Spanish', () => {
    for (const locale of ['en', 'es']) {
      const { container, unmount } = renderIn(<StartPage name="Notes" level="guide" />, locale);
      expect(container.textContent).toContain(locale === 'en' ? 'can wait' : 'pueden esperar');
      expect(readableText(container).filter((x) => /studio\.start\./.test(x))).toEqual([]);
      unmount();
    }
  });
});

describe('Not this project', () => {
  it('shows an empty list in words, a list as written, and a long line wrapped', () => {
    const { rerender } = renderIn(<NotThisCard name="Notes" lines={[]} />);
    expect(screen.getByText('Nothing yet. Add a line for anything you never want.')).toBeTruthy();
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
    const long = 'x'.repeat(300);
    rerender(
      <I18nProvider translator={translator}>
        <NotThisCard name="Notes" lines={['No ads, ever.', long]} />
      </I18nProvider>,
    );
    expect(screen.getByText('No ads, ever.')).toBeTruthy();
    expect(screen.getByText(long).style.overflowWrap).toBe('anywhere');
    expect(screen.getByText(/What Notes will not do/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Not this project' })).toBeTruthy();
  });

  it('adds a trimmed line from Add a line and closes the field; an empty line cannot be added', () => {
    const onAdd = vi.fn();
    renderIn(<NotThisCard name="Notes" lines={[]} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
    const add = screen.getByRole('button', { name: 'Add' });
    const field = screen.getByRole('textbox', { name: 'Add a line' });
    expect(add).toHaveProperty('disabled', true);
    fireEvent.change(field, { target: { value: '  No ads  ' } });
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith('No ads');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('starts with a line being typed and cannot add without a handler', () => {
    renderIn(<NotThisCard name="Notes" lines={[]} typing="No ads" />);
    expect((screen.getByRole('textbox', { name: 'Add a line' }) as HTMLInputElement).value).toBe(
      'No ads',
    );
    expect(screen.getByRole('button', { name: 'Add' })).toHaveProperty('disabled', true);
  });

  it('edits a line as a request to the agent: new words only, Cancel keeps it', () => {
    const onEdit = vi.fn();
    renderIn(<NotThisCard name="Notes" lines={['No ads', 'No sale']} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit: No sale' }));
    const field = screen.getByRole('textbox', { name: 'The line, as it should read' });
    const ask = screen.getByRole('button', { name: 'Ask for the change' });
    expect(ask).toHaveProperty('disabled', true);
    fireEvent.change(field, { target: { value: 'No sale of notes, ever ' } });
    fireEvent.click(ask);
    expect(onEdit).toHaveBeenCalledWith('No sale', 'No sale of notes, ever');
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit: No ads' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('No ads')).toBeTruthy();
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe('the app icon', () => {
  it('draws the placeholder: the first letter on the brand colour, and says it is one', () => {
    renderIn(<AppIconCard name="notes" color="#1d3557" />);
    const holder = screen.getByRole('img', { name: 'A placeholder icon with the letter N' });
    expect(holder.textContent).toBe('N');
    expect(holder.style.background).toContain('rgb(29, 53, 87)');
    expect(holder.style.color).toBe('rgb(255, 255, 255)');
    expect(
      screen.getByText(
        'A placeholder: add your icon, or ask the agent to make one, before a store build',
      ),
    ).toBeTruthy();
  });

  it('shows the file instead, without the placeholder line', () => {
    renderIn(<AppIconCard name="Notes" src="blob:icon" />);
    expect(screen.getByRole('img', { name: 'The app icon' }).getAttribute('src')).toBe('blob:icon');
    expect(screen.queryByText(/A placeholder:/)).toBeNull();
  });

  it('draws no placeholder and no placeholder line while an existing icon is not read', () => {
    renderIn(<AppIconCard name="Notes" pending />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText(/A placeholder:/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeTruthy();
  });

  it('picks a readable letter colour and a letter for any name', () => {
    expect(readableOn('#ffffff')).toBe('#000000');
    expect(readableOn('#101010')).toBe('#ffffff');
    expect(readableOn('brand')).toBe('var(--brand-on-solid)');
    expect(iconLetter('  émile')).toBe('É');
    expect(iconLetter('   ')).toBe('•');
    // Turkish capitals follow the page's language: a dotted i stays dotted.
    expect(iconLetter('ilk', 'tr')).toBe('İ');
    expect(iconLetter('ilk', 'en')).toBe('I');
    renderIn(<IconPlaceholder name="Zed" />);
    expect(screen.getByRole('img').style.background).toContain('var(--brand-solid)');
  });

  it('sends a good PNG to onUpload', async () => {
    const onUpload = vi.fn();
    renderIn(<AppIconCard name="Notes" onUpload={onUpload} />);
    const good = file(png(1024, 1024));
    choose(good);
    await waitFor(() => expect(onUpload).toHaveBeenCalledWith(good));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['not a PNG', file(png(1024, 1024), 'image/jpeg'), 'The icon must be a PNG file.'],
    ['PNG type but other bytes', file(new Uint8Array(64)), 'The icon must be a PNG file.'],
    [
      'the wrong size',
      file(png(512, 256)),
      'The icon must be exactly 1024 by 1024 pixels; this one is 512 by 256.',
    ],
    [
      'over 1 MB',
      file(png(1024, 1024, 1_572_864)),
      'The icon must be 1 MB or less; this one is 1.5 MB.',
    ],
  ])('refuses %s with its sentence and does not send it', async (_name, bad, sentence) => {
    const onUpload = vi.fn();
    renderIn(<AppIconCard name="Notes" onUpload={onUpload} />);
    choose(bad);
    await screen.findByText(sentence);
    expect(onUpload).not.toHaveBeenCalled();
  });

  it('shows the server’s refusal, and the agent button calls back', () => {
    const onAskIcon = vi.fn();
    renderIn(
      <AppIconCard
        name="Notes"
        refused="The file is not a PNG."
        onAskIcon={onAskIcon}
        onUpload={() => {}}
      />,
    );
    expect(screen.getByText('The file is not a PNG.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ask the agent' }));
    expect(onAskIcon).toHaveBeenCalledOnce();
  });

  it('opens the file chooser from Upload and has nothing to click without handlers', () => {
    renderIn(<AppIconCard name="Notes" onUpload={() => {}} />);
    const click = vi.spyOn(screen.getByTestId('icon-file') as HTMLInputElement, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(click).toHaveBeenCalledOnce();
    cleanup();
    renderIn(<AppIconCard name="Notes" />);
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Ask the agent' })).toHaveProperty('disabled', true);
  });

  it('says it is not a PNG when the browser cannot read the file', async () => {
    const onUpload = vi.fn();
    const read = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function (
      this: FileReader,
    ) {
      this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>);
    });
    renderIn(<AppIconCard name="Notes" onUpload={onUpload} />);
    choose(file(png(1024, 1024)));
    await screen.findByText('The icon must be a PNG file.');
    expect(onUpload).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('reads a PNG’s own size', () => {
    expect(pngSize(png(1024, 1024))).toEqual({ width: 1024, height: 1024 });
    expect(pngSize(new Uint8Array(10))).toBeNull();
    const bad = png(1, 1);
    bad[12] = 0;
    expect(pngSize(bad)).toBeNull();
    expect(iconProblem(png(1024, 1024))).toBeNull();
    expect(iconProblem(png(1024, 1024, 1024 * 1024 + 1))?.kind).toBe('tooBig');
  });
});
