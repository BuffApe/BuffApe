import { type Catalog, createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shellCatalog } from '../catalog.ts';
import { configureThemes } from '../themes.ts';
import {
  EnterCodeView,
  GateChoicesView,
  PickerView,
  SetPinView,
  ShowCodeView,
  ThisDeviceView,
  WelcomeView,
} from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const show = (ui: ReactNode, locale = 'en', product: Catalog[] = []) => {
  const translator = createI18n({ catalogs: [shellCatalog, ...product], locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const disabled = (name: string | RegExp) => button(name).getAttribute('aria-disabled') === 'true';
const profiles = [
  { id: 'p1', name: 'Mila' },
  { id: 'p2', name: 'Tomás' },
];

describe('WelcomeView', () => {
  it('offers sign-in and entering a code', () => {
    const onSignIn = vi.fn();
    const onEnterCode = vi.fn();
    show(<WelcomeView onSignIn={onSignIn} onEnterCode={onEnterCode} />);
    screen.getByText("This device isn't set up yet");
    fireEvent.click(button(/Sign in/));
    fireEvent.click(button(/Enter a code/));
    expect(onSignIn).toHaveBeenCalledOnce();
    expect(onEnterCode).toHaveBeenCalledOnce();
  });
});

describe('EnterCodeView', () => {
  const base = {
    length: 6,
    onCode: vi.fn(),
    name: 'Kitchen tablet',
    onName: vi.fn(),
    onBack: vi.fn(),
  };

  it('pairs only once every digit is in and the device has a name', () => {
    const onSubmit = vi.fn();
    const { rerender } = show(<EnterCodeView {...base} code="4829" onSubmit={onSubmit} />);
    screen.getByText('6 digits');
    expect(disabled('Set up this device')).toBe(true);
    fireEvent.click(button('Set up this device'));
    expect(onSubmit).not.toHaveBeenCalled();
    rerender(
      <I18nProvider translator={createI18n({ catalogs: [shellCatalog], locale: 'en' })}>
        <EnterCodeView {...base} code="482917" onSubmit={onSubmit} />
      </I18nProvider>,
    );
    fireEvent.click(button('Set up this device'));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('says plainly when a code did not work, or too many tries came from here', () => {
    show(<EnterCodeView {...base} code="482917" onSubmit={vi.fn()} error="wrong" />);
    screen.getByText(/That code didn't work/);
    cleanup();
    show(<EnterCodeView {...base} code="482917" onSubmit={vi.fn()} error="tooMany" />, 'es');
    screen.getByText(/Demasiados intentos/);
  });
});

describe('ShowCodeView', () => {
  const base = { code: '482917', profiles: ['Mila', 'Tomás'], onDone: vi.fn(), onBack: vi.fn() };

  it('shows the code in two halves with its countdown and who it is for', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-12T10:00:00Z') });
    const onDone = vi.fn();
    show(
      <ShowCodeView
        {...base}
        onDone={onDone}
        onNewCode={vi.fn()}
        expiresAt="2026-10-12T10:10:00.000Z"
      />,
    );
    screen.getByText('482 917');
    screen.getByLabelText('Code 4 8 2 9 1 7');
    screen.getByText('Works for 10:00 more');
    act(() => void vi.advanceTimersByTime(1000));
    screen.getByText('Works for 9:59 more');
    screen.getByText('For Mila and Tomás');
    fireEvent.click(button('Done'));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('once expired, makes a new code the main action', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-12T10:00:00Z') });
    const onNewCode = vi.fn();
    show(
      <ShowCodeView {...base} onNewCode={onNewCode} expiresAt="2026-10-12T09:59:00.000Z" />,
      'es',
    );
    screen.getByText('Este código ha caducado.');
    screen.getByText('Para Mila y Tomás');
    expect(screen.queryByRole('button', { name: 'Listo' })).toBeNull();
    fireEvent.click(button('Crear un código nuevo'));
    expect(onNewCode).toHaveBeenCalledOnce();
  });
});

describe('ThisDeviceView', () => {
  const base = {
    profiles,
    name: 'Kitchen tablet',
    onName: vi.fn(),
    onSetPin: vi.fn(),
    onAnotherDevice: vi.fn(),
    onBack: vi.fn(),
  };

  it('needs a PIN first: says so, and waits to start', () => {
    const onSetPin = vi.fn();
    show(
      <ThisDeviceView
        {...base}
        onSetPin={onSetPin}
        selected={['p1']}
        onToggle={vi.fn()}
        pinSet={false}
        onStart={vi.fn()}
      />,
    );
    screen.getByText(/Set a PIN first/);
    expect(disabled('Use for profiles')).toBe(true);
    expect(disabled('Set up another device')).toBe(true);
    fireEvent.click(button('Set a PIN'));
    expect(onSetPin).toHaveBeenCalledOnce();
  });

  it('switches profiles on and off, and starts with a PIN and a profile', () => {
    const onToggle = vi.fn();
    const onStart = vi.fn();
    show(
      <ThisDeviceView {...base} selected={['p1']} onToggle={onToggle} pinSet onStart={onStart} />,
    );
    expect(screen.queryByText(/Set a PIN first/)).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Tomás' }));
    expect(onToggle).toHaveBeenCalledWith('p2', true);
    fireEvent.click(button('Use for profiles'));
    expect(onStart).toHaveBeenCalledOnce();
  });

  it('with no profile chosen, neither starts nor shows a code', () => {
    show(<ThisDeviceView {...base} selected={[]} onToggle={vi.fn()} pinSet onStart={vi.fn()} />);
    expect(disabled('Use for profiles')).toBe(true);
    expect(disabled('Set up another device')).toBe(true);
  });
});

describe('PickerView and the gate', () => {
  const gate = { length: 4, pin: '', onPin: vi.fn(), onClose: vi.fn() };

  it('picks a profile, and the gate has a neutral name the product can change', () => {
    const onPick = vi.fn();
    const onGate = vi.fn();
    show(<PickerView profiles={profiles} onPick={onPick} onGate={onGate} />);
    screen.getByText('Who’s using this device?');
    fireEvent.click(button('Tomás'));
    fireEvent.click(button(/Members/));
    expect(onPick).toHaveBeenCalledWith('p2');
    expect(onGate).toHaveBeenCalledOnce();
    cleanup();
    const product = { en: { 'shell.devices.gate.button': 'Grown-ups' } };
    show(<PickerView profiles={profiles} onPick={onPick} onGate={onGate} />, 'en', [product]);
    button(/Grown-ups/);
  });

  it('a wrong PIN is a gentle note with the tries left', () => {
    show(
      <PickerView
        profiles={profiles}
        onPick={vi.fn()}
        onGate={vi.fn()}
        gate={{ ...gate, state: 'wrong', triesLeft: 1 }}
      />,
    );
    screen.getByText('Members only');
    expect(screen.getByRole('alert').textContent).toBe(
      "That's not the PIN. 1 more try before a short wait.",
    );
  });

  it('locked, the keys stay visibly off and the note counts down the server’s seconds as 0:30', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-12T10:00:00Z') });
    const onPin = vi.fn();
    show(
      <PickerView
        profiles={profiles}
        onPick={vi.fn()}
        onGate={vi.fn()}
        gate={{ ...gate, onPin, state: 'locked', seconds: 30 }}
      />,
      'es',
    );
    expect(screen.getByRole('alert').textContent).toBe(
      'Demasiados intentos. Vuelve a intentarlo en 0:30.',
    );
    for (const key of ['1', '0', 'Borrar']) {
      expect(button(key).getAttribute('aria-disabled')).toBe('true');
    }
    fireEvent.click(button('1'));
    expect(onPin).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(21_000));
    expect(screen.getByRole('alert').textContent).toContain(' 0:09.');
  });

  it('enters digits while ready', () => {
    const onPin = vi.fn();
    show(
      <PickerView
        profiles={profiles}
        onPick={vi.fn()}
        onGate={vi.fn()}
        gate={{ ...gate, pin: '2', onPin, state: 'ready' }}
      />,
    );
    screen.getByLabelText('1 of 4 digits entered');
    fireEvent.click(button('7'));
    expect(onPin).toHaveBeenCalledWith('27');
  });
});

describe('GateChoicesView', () => {
  it('offers sign-in or removing the device, and asks before removing', () => {
    const handlers = { onSignIn: vi.fn(), onRemove: vi.fn(), onBack: vi.fn() };
    show(<GateChoicesView {...handlers} />);
    fireEvent.click(button(/Sign in/));
    fireEvent.click(button(/Remove this device/));
    expect(handlers.onSignIn).toHaveBeenCalledOnce();
    expect(handlers.onRemove).toHaveBeenCalledOnce();
    expect(screen.queryByText('Remove this device?')).toBeNull();
    cleanup();
    const confirm = { onConfirm: vi.fn(), onCancel: vi.fn() };
    show(<GateChoicesView {...handlers} confirm={confirm} />);
    screen.getByText('Remove this device?');
    fireEvent.click(button('Remove'));
    fireEvent.click(button('Keep it'));
    expect(confirm.onConfirm).toHaveBeenCalledOnce();
    expect(confirm.onCancel).toHaveBeenCalled();
  });
});

describe('SetPinView', () => {
  const base = { length: 4, onPin: vi.fn(), onSignIn: vi.fn(), onBack: vi.fn() };

  it('moves on only with every digit in', () => {
    const onNext = vi.fn();
    const { rerender } = show(<SetPinView {...base} step="enter" pin="19" onNext={onNext} />);
    screen.getByText(/Choose a 4-digit PIN/);
    expect(disabled('Next')).toBe(true);
    rerender(
      <I18nProvider translator={createI18n({ catalogs: [shellCatalog], locale: 'en' })}>
        <SetPinView {...base} step="enter" pin="1972" onNext={onNext} />
      </I18nProvider>,
    );
    fireEvent.click(button('Next'));
    expect(onNext).toHaveBeenCalledOnce();
  });

  it('says when the two PINs differ, then saves', () => {
    show(<SetPinView {...base} step="confirm" pin="" mismatch onNext={vi.fn()} />);
    screen.getByText('Enter the same PIN again.');
    expect(screen.getByRole('alert').textContent).toBe("Those PINs don't match. Try again.");
    button('Save PIN');
  });

  it('changing the PIN without a recent sign-in asks to sign in again', () => {
    const onSignIn = vi.fn();
    show(
      <SetPinView {...base} onSignIn={onSignIn} step="sign-in" changing pin="" onNext={vi.fn()} />,
    );
    screen.getByText('Change the PIN');
    expect(screen.queryByLabelText(/digits entered/)).toBeNull();
    fireEvent.click(button('Sign in again'));
    expect(onSignIn).toHaveBeenCalledOnce();
  });
});
