// Where it runs: Web is always on, iOS and Android switch through a sheet, the runner's refusal shows.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { readableText } from '../../../test/helpers.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { suggestStoreId, validStoreId } from './store-id-suggest.ts';
import { WhereItRuns, type WhereItRunsProps } from './WhereItRuns.tsx';

afterEach(cleanup);

const renderIn = (ui: React.ReactElement, locale = 'en') => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], pseudo: true, locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};

const off = { on: false };
const base: WhereItRunsProps = {
  name: 'Notes',
  domain: 'quietnotes.org',
  platforms: { ios: off, android: off },
};

describe('the store ID suggestion', () => {
  it('keeps a real ID the app already holds, fixed', () => {
    expect(
      suggestStoreId({ current: 'org.acme.notes', name: 'Notes', domain: 'other.com' }),
    ).toEqual({ id: 'org.acme.notes', fixed: true, suggested: false });
  });

  it('makes one from the domain, reversed, with the name last', () => {
    expect(suggestStoreId({ domain: 'https://www.Quiet.co.uk/x?y', name: 'My Notes!' })).toEqual({
      id: 'uk.co.quiet.mynotes',
      fixed: false,
      suggested: true,
    });
    expect(suggestStoreId({ domain: 'acme.com', name: '123' }).id).toBe('com.acme.app123');
    expect(suggestStoreId({ domain: 'acme.com', name: '***' }).id).toBe('com.acme.app');
  });

  it('treats a placeholder ID as none, and never invents an example ID', () => {
    const placeholder = suggestStoreId({
      current: 'com.example.notes',
      placeholder: true,
      name: 'Notes',
    });
    expect(placeholder).toEqual({ id: '', fixed: false, suggested: false });
    expect(suggestStoreId({ name: 'Notes' }).id).toBe('');
    expect(suggestStoreId({ domain: 'my-site.com', name: 'Notes' }).id).toBe('');
    expect(suggestStoreId({ domain: 'localhost', name: 'Notes' }).id).toBe('');
    expect(suggestStoreId({ current: 'bad id', name: 'Notes', domain: 'acme.com' }).fixed).toBe(
      false,
    );
  });

  it('knows a valid reverse-domain ID', () => {
    expect(validStoreId('com.acme.notes')).toBe(true);
    expect(validStoreId('notes')).toBe(false);
    expect(validStoreId('com.1acme.notes')).toBe(false);
    expect(validStoreId('com..notes')).toBe(false);
    expect(validStoreId('')).toBe(false);
  });
});

describe('Where it runs', () => {
  it('keeps Web on with its reason, and draws iOS and Android off', () => {
    renderIn(<WhereItRuns {...base} />);
    const web = screen.getByRole('switch', { name: 'Web builds' });
    expect(web.getAttribute('aria-checked')).toBe('true');
    expect(web).toHaveProperty('disabled', true);
    expect(screen.getByText('The admin console and the web app need it.')).toBeTruthy();
    for (const name of ['iOS builds', 'Android builds'])
      expect(screen.getByRole('switch', { name }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/saved with your next Save/)).toBeTruthy();
  });

  it('draws no switches, only Unknown, when the platforms are unknown', () => {
    renderIn(<WhereItRuns name="Notes" />);
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.getByText('Unknown')).toBeTruthy();
  });

  it('opens the sheet with the suggestion and the plain warning, and Cancel closes it', () => {
    const onEnable = vi.fn();
    renderIn(<WhereItRuns {...base} onEnable={onEnable} />);
    fireEvent.click(screen.getByRole('switch', { name: 'iOS builds' }));
    const sheet = screen.getByRole('dialog', { name: 'Turn on iOS' });
    expect(
      (within(sheet).getByRole('textbox', { name: 'Store ID' }) as HTMLInputElement).value,
    ).toBe('org.quietnotes.notes');
    expect(
      within(sheet).getByText('It cannot change after your first store release.'),
    ).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onEnable).not.toHaveBeenCalled();
  });

  it('with no domain the field is empty with only the hint, and Turn on waits for a valid ID', () => {
    const onEnable = vi.fn();
    renderIn(<WhereItRuns {...base} domain={undefined} onEnable={onEnable} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Android builds' }));
    const field = screen.getByRole('textbox', { name: 'Store ID' }) as HTMLInputElement;
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('com.yourdomain.name');
    const turnOn = screen.getByRole('button', { name: 'Turn on' });
    expect(turnOn).toHaveProperty('disabled', true);
    fireEvent.change(field, { target: { value: 'nonsense' } });
    expect(screen.getByText('A store ID looks like com.yourdomain.name.')).toBeTruthy();
    expect(turnOn).toHaveProperty('disabled', true);
    fireEvent.change(field, { target: { value: 'com.acme.notes' } });
    fireEvent.click(turnOn);
    expect(onEnable).toHaveBeenCalledWith('android', 'com.acme.notes');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('confirm calls onEnable with the suggested ID', () => {
    const onEnable = vi.fn();
    renderIn(<WhereItRuns {...base} onEnable={onEnable} />);
    fireEvent.click(screen.getByRole('switch', { name: 'iOS builds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(onEnable).toHaveBeenCalledWith('ios', 'org.quietnotes.notes');
  });

  it('shows a real ID read-only and a placeholder as a placeholder', () => {
    const platforms = {
      ios: { on: false, id: 'org.acme.notes' },
      android: { on: true, id: 'com.example.notes', placeholder: true },
    };
    renderIn(<WhereItRuns {...base} platforms={platforms} onEnable={() => {}} />);
    expect(screen.getByText('On, with a placeholder store ID')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'iOS builds' }));
    const field = screen.getByRole('textbox', { name: 'Store ID' }) as HTMLInputElement;
    expect(field.value).toBe('org.acme.notes');
    expect(field.disabled).toBe(true);
    expect(screen.getByText('Already set in your app. It stays.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turn on' })).toHaveProperty('disabled', false);
  });

  it('turning one off confirms what stops and what stays, then calls onDisable', () => {
    const onDisable = vi.fn();
    const platforms = { ios: { on: true, id: 'org.acme.notes' }, android: off };
    renderIn(<WhereItRuns {...base} platforms={platforms} onDisable={onDisable} />);
    expect(screen.getByText('On, store ID org.acme.notes')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'iOS builds' }));
    const sheet = screen.getByRole('dialog', { name: 'Turn off iOS' });
    expect(
      within(sheet).getByText('Stops its builds. Removes no code. The store ID stays.'),
    ).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(onDisable).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch', { name: 'iOS builds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(onDisable).toHaveBeenCalledWith('ios');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cannot confirm without handlers', () => {
    const platforms = { ios: { on: true, id: 'org.acme.notes' }, android: off };
    renderIn(
      <WhereItRuns {...base} platforms={platforms} open={{ platform: 'ios', mode: 'off' }} />,
    );
    expect(screen.getByRole('button', { name: 'Turn off' })).toHaveProperty('disabled', true);
    cleanup();
    renderIn(<WhereItRuns {...base} open={{ platform: 'ios', mode: 'on' }} />);
    expect(screen.getByRole('button', { name: 'Turn on' })).toHaveProperty('disabled', true);
  });

  it('shows the runner’s refusal under its own row only', () => {
    const refusal = { platform: 'android' as const, text: 'The store ID cannot change.' };
    renderIn(<WhereItRuns {...base} refusal={refusal} />);
    const text = screen.getByText('The store ID cannot change.');
    expect(text.closest('li')?.textContent).toContain('Android');
    expect(text.closest('li')?.textContent).not.toContain('iOS');
  });

  it('has every string in Spanish', () => {
    const { container } = renderIn(
      <WhereItRuns {...base} open={{ platform: 'ios', mode: 'on' }} onEnable={() => {}} />,
      'es',
    );
    expect(readableText(container).filter((x) => /studio\.start\./.test(x))).toEqual([]);
    expect(
      screen.getByText('No puede cambiar después de tu primera publicación en la tienda.'),
    ).toBeTruthy();
  });
});

describe('platforms chosen in a chat card', () => {
  it('opens each change in turn, iOS first, and nothing when they match', () => {
    const onEnable = vi.fn();
    const onDisable = vi.fn();
    renderIn(
      <WhereItRuns
        {...base}
        platforms={{ ios: off, android: { on: true } }}
        wanted={{ ios: true, android: false }}
        onEnable={onEnable}
        onDisable={onDisable}
      />,
    );
    const first = screen.getByRole('dialog', { name: 'Turn on iOS' });
    fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }));
    const second = screen.getByRole('dialog', { name: 'Turn off Android' });
    fireEvent.click(within(second).getByRole('button', { name: 'Turn off' }));
    expect(onDisable).toHaveBeenCalledWith('android');
    expect(onEnable).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens nothing when the chosen platforms are already set', () => {
    renderIn(<WhereItRuns {...base} wanted={{ ios: false, android: false }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
