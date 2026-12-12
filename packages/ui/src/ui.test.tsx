import { themes, toNative } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  Chip,
  DirectionProvider,
  Icon,
  IconButton,
  OptionList,
  Page,
  PHONE_BREAKPOINT,
  SettingRow,
  Sheet,
  StepPath,
  Switch,
  Text,
  TextField,
  TopBar,
  usePhone,
} from './index.ts';
import { fadeIn } from './test/modal.ts';

const color = toNative(themes.neutral).light.color;
/** jsdom reports colors as rgb(). */
const rgb = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

afterEach(cleanup);

describe('Button', () => {
  it('is a button named by its label; primary fills with the brand', () => {
    const onPress = vi.fn();
    render(<Button onPress={onPress}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.style.backgroundColor).toBe(rgb(color['brand-solid']));
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('disabled: says so, uses the disabled text color and ignores presses', () => {
    const onPress = vi.fn();
    render(
      <Button variant="secondary" disabled onPress={onPress}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('Save').style.color).toBe(rgb(color['text-disabled']));
    fireEvent.click(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('disabled: readable words at regular weight, edged like a control on a muted surface', () => {
    render(<Button disabled>Start lesson</Button>);
    const button = screen.getByRole('button', { name: 'Start lesson' });
    const label = screen.getByText('Start lesson');
    expect(label.style.fontWeight).toBe('400');
    expect(button.style.backgroundColor).toBe(rgb(color['surface-sunken']));
    expect(button.style.borderTopColor).toBe(rgb(color['border-control']));
    expect(button.style.opacity).toBe('');
  });

  it('loading: busy, with a spinner, and ignores presses', () => {
    const onPress = vi.fn();
    render(
      <Button loading onPress={onPress}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.style.opacity).toBe(''); // the label keeps its full contrast
    expect(screen.getByRole('progressbar')).toBeTruthy();
    fireEvent.click(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a small button is still a 44 point touch target, in every theme', () => {
    render(
      <>
        <Button size="sm">Sign out</Button>
        <IconButton icon="x" label="Close" size="sm" />
      </>,
    );
    // Neutral's small control now matches the theme's touch target.
    const { size } = toNative(themes.neutral).light;
    expect(size['control-sm']).toBe(size.target);
    expect(
      Number.parseFloat(screen.getByRole('button', { name: 'Sign out' }).style.minHeight),
    ).toBe(size.target);
    expect(Number.parseFloat(screen.getByRole('button', { name: 'Close' }).style.height)).toBe(
      size.target,
    );
    // The rule is only as good as the token: no theme sets its target under 44.
    for (const theme of Object.values(themes)) {
      expect(toNative(theme).light.size.target).toBeGreaterThanOrEqual(44);
    }
  });

  it('every variant renders its label', () => {
    for (const variant of ['primary', 'secondary', 'ghost', 'tonal', 'danger'] as const) {
      render(
        <Button variant={variant} icon="check">
          {variant}
        </Button>,
      );
      expect(screen.getByRole('button', { name: variant })).toBeTruthy();
    }
  });
});

describe('IconButton and Icon', () => {
  it('an icon button is named by its label and reports a toggle state', () => {
    render(<IconButton icon="settings" label="Settings" pressed />);
    const button = screen.getByRole('button', { name: 'Settings' });
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('directional icons mirror right-to-left; others do not', () => {
    const { container } = render(
      <DirectionProvider dir="rtl">
        <Icon name="arrow-left" />
        <Icon name="check" />
      </DirectionProvider>,
    );
    const [back, check] = [...container.querySelectorAll('svg')];
    expect(back?.getAttribute('data-style')).toContain('scaleX');
    expect(check?.getAttribute('data-style')).toBeNull();
  });

  it('an icon without a label is hidden from screen readers', () => {
    const { container } = render(<Icon name="check" />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Chip and Banner', () => {
  it('a chip shows its words', () => {
    render(
      <Chip tone="success" icon="circle-check">
        Ready
      </Chip>,
    );
    expect(screen.getByText('Ready')).toBeTruthy();
  });

  it('an error banner is an alert; dismiss works', () => {
    const onDismiss = vi.fn();
    render(
      <Banner tone="error" title="Couldn't save" onDismiss={onDismiss} dismissLabel="Dismiss">
        Try again in a moment.
      </Banner>,
    );
    expect(screen.getByRole('alert').textContent).toContain("Couldn't save");
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe('TextField', () => {
  it('is labeled, reports typing and shows an error', () => {
    const onChange = vi.fn();
    render(<TextField label="Email" value="" onChange={onChange} error="Enter an email." />);
    const input = screen.getByLabelText('Email');
    fireEvent.change(input, { target: { value: 'mia@example.test' } });
    expect(onChange).toHaveBeenCalledWith('mia@example.test');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter an email.')).toBeTruthy();
  });

  it('a password field hides what is typed', () => {
    render(<TextField label="Password" value="secret" type="password" />);
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('password');
  });

  it('a text area takes the panel radius, a single line the control radius', () => {
    const radius = toNative(themes.neutral).light.radius;
    render(
      <>
        <TextField label="Name" value="" />
        <TextField label="Note" value="" multiline />
      </>,
    );
    expect(screen.getByLabelText('Name').style.borderTopLeftRadius).toBe(
      `${radius['radius-control']}px`,
    );
    expect(screen.getByLabelText('Note').style.borderTopLeftRadius).toBe(
      `${radius['radius-panel']}px`,
    );
  });

  it('in every theme the panel radius is no pill, so a text area never clips its first line', () => {
    for (const theme of Object.values(themes)) {
      const { radius } = toNative(theme).light;
      expect(radius['radius-panel']).toBeLessThan(radius['radius-pill']);
    }
  });
});

describe('Switch, SettingRow and OptionList', () => {
  it('a switch reports its state and toggles', () => {
    const onChange = vi.fn();
    render(<Switch label="Sounds" on onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Sounds' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('a disabled switch turns grey, keeps its edge and ignores presses', () => {
    const onChange = vi.fn();
    render(<Switch label="Sounds" on disabled onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Sounds' });
    const track = toggle.firstElementChild as HTMLElement;
    expect(track.style.opacity).toBe('');
    expect(track.style.backgroundColor).toBe(rgb(color['surface-pressed']));
    expect(track.style.borderTopColor).toBe(rgb(color['border-control']));
    fireEvent.click(toggle);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a pressable setting row is a button', () => {
    const onPress = vi.fn();
    render(<SettingRow label="Language" help="English" onPress={onPress} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('an option list is a radio group with one choice checked', () => {
    const onSelect = vi.fn();
    render(
      <OptionList
        label="Language"
        selected="en"
        onSelect={onSelect}
        options={[
          { id: 'en', label: 'English', lang: 'en' },
          { id: 'es', label: 'español', sub: 'Spanish', lang: 'es' },
        ]}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Language' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    fireEvent.click(radios[1] as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith('es');
  });

  const languages = [
    { id: 'en', label: 'English', sub: 'Inglés', lang: 'en' },
    { id: 'es', label: 'español', lang: 'es' },
  ];

  it('right-to-left: the words take the reading direction, so the row mirrors from the start', () => {
    const { container } = render(
      <div dir="rtl">
        <DirectionProvider dir="rtl">
          <OptionList label="Idioma" selected="en" options={languages} />
        </DirectionProvider>
      </div>,
    );
    // The row lays out from the right; its words must align to the right too, even when Latin
    // (a language's own name): the browser would otherwise guess left-to-right from the letters.
    const [row] = screen.getAllByRole('radio');
    expect(row?.style.flexDirection).toBe('row');
    for (const words of ['English', 'Inglés', 'español']) {
      expect(screen.getByText(words).getAttribute('dir')).toBe('rtl');
    }
    // The language still names the words, for the right font.
    expect(screen.getByText('English').getAttribute('lang')).toBe('en');
    // No physical sides: the mark is last, so it sits at the end of the row, the left.
    expect(container.innerHTML).not.toMatch(/(margin|padding)-(left|right)|[\s"](left|right):/);
  });

  it('left-to-right: the words are left-to-right', () => {
    render(<OptionList label="Language" selected="en" options={languages} />);
    expect(screen.getByText('English').getAttribute('dir')).toBe('ltr');
  });

  it('a setting row: its label and help take the reading direction; a plain Text still guesses', () => {
    render(
      <DirectionProvider dir="rtl">
        <SettingRow label="Signed in as mia" help="Only you see this." />
        <Text>Mia's note</Text>
      </DirectionProvider>,
    );
    expect(screen.getByText('Signed in as mia').getAttribute('dir')).toBe('rtl');
    expect(screen.getByText('Only you see this.').getAttribute('dir')).toBe('rtl');
    // User content keeps the browser's guess from its first letter.
    expect(screen.getByText("Mia's note").getAttribute('dir')).toBe('auto');
    cleanup();
    render(<SettingRow label="Signed in as mia" />);
    expect(screen.getByText('Signed in as mia').getAttribute('dir')).toBe('ltr');
  });
});

/** React Native Web reads the window width from the root element, which jsdom leaves at 0. */
const setWidth = (width: number) => {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: width,
  });
  window.dispatchEvent(new Event('resize'));
};

describe('StepPath', () => {
  beforeEach(() => setWidth(1024));
  afterEach(() => setWidth(0));

  const states = () =>
    [...document.querySelectorAll<HTMLElement>('[data-testid^="step-"]')].map((el) =>
      (el.dataset.testid ?? '').replace('step-', ''),
    );

  it('announces the step it is on', () => {
    render(<StepPath total={9} current={2} label="Step 3 of 9" caption="3 of 9" />);
    const path = screen.getByRole('progressbar', { name: 'Step 3 of 9' });
    expect(path.getAttribute('aria-valuenow')).toBe('3');
    expect(path.getAttribute('aria-valuemin')).toBe('1');
    expect(path.getAttribute('aria-valuemax')).toBe('9');
    expect(screen.getByText('3 of 9')).toBeTruthy();
  });

  it('done, current and upcoming steps look different, in the brand and border colors', () => {
    render(<StepPath total={4} current={1} label="Step 2 of 4" />);
    expect(states()).toEqual(['done', 'current', 'upcoming', 'upcoming']);
    const [done] = screen.getAllByTestId('step-done');
    const [current] = screen.getAllByTestId('step-current');
    const [upcoming] = screen.getAllByTestId('step-upcoming');
    // Done: filled with the brand and a check; current: a brand ring and dot; upcoming: an empty ring.
    expect(done?.style.backgroundColor).toBe(rgb(color['brand-solid']));
    expect(done?.querySelector('svg')).toBeTruthy();
    expect(current?.style.borderTopColor).toBe(rgb(color['brand-solid']));
    expect(current?.querySelector('svg')).toBeNull();
    expect(current?.childElementCount).toBe(1);
    expect(upcoming?.style.borderTopColor).toBe(rgb(color['border-control']));
    expect(upcoming?.childElementCount).toBe(0);
  });

  it('a finished path has every step done', () => {
    render(<StepPath total={3} current={3} label="Done" caption="Done" />);
    expect(states()).toEqual(['done', 'done', 'done']);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('3');
  });

  it('hides the caption on narrow screens but still announces the step', () => {
    setWidth(375);
    render(<StepPath total={5} current={0} label="Step 1 of 5" caption="1 of 5" />);
    expect(screen.queryByText('1 of 5')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Step 1 of 5' })).toBeTruthy();
  });

  it('right-to-left: steps keep their order, laid out from the start with no left or right', () => {
    const { container } = render(
      <div dir="rtl">
        <DirectionProvider dir="rtl">
          <StepPath total={3} current={1} label="Paso 2 de 3" caption="2 de 3" />
        </DirectionProvider>
      </div>,
    );
    // First in the DOM is first in reading order; the browser lays a row out from the right.
    expect(states()).toEqual(['done', 'current', 'upcoming']);
    const path = screen.getByRole('progressbar');
    expect(path.style.flexDirection).toBe('row');
    expect(container.innerHTML).not.toMatch(/(margin|padding)-(left|right)|[\s"](left|right):/);
  });
});

describe('The frame', () => {
  it('Top bar, Page and Action bar, with the primary action', () => {
    render(
      <AppFrame
        topBar={<TopBar title="Notes" actions={<IconButton icon="settings" label="Settings" />} />}
        actionBar={<ActionBar status="Saved" primary={<Button>Save note</Button>} />}
      >
        <Page>
          <Text variant="heading-1">Your notes</Text>
        </Page>
      </AppFrame>,
    );
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your notes' })).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save note' })).toBeTruthy();
  });

  it('a Page is comfortable by default; compact tightens its spacing and gap', () => {
    const page = (density?: 'comfortable' | 'compact') => {
      const { container } = render(
        <Page {...(density ? { density } : {})}>
          <Text>Block</Text>
        </Page>,
      );
      const outer = container.firstElementChild as HTMLElement;
      const inner = outer.firstElementChild as HTMLElement;
      cleanup();
      return { pad: outer.style.paddingTop, gap: inner.style.rowGap || inner.style.gap };
    };
    expect(page()).toEqual({ pad: '32px', gap: '24px' });
    expect(page('comfortable')).toEqual(page());
    expect(page('compact')).toEqual({ pad: '16px', gap: '16px' });
  });

  it('a Page keeps an explicit gap in any density', () => {
    const { container } = render(
      <Page density="compact" gap="space-2">
        <Text>Block</Text>
      </Page>,
    );
    const inner = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
    expect(inner.style.rowGap || inner.style.gap).toBe('8px');
  });

  it('a transparent Page exposes the canvas while the default keeps the page fill', () => {
    const page = (transparent: boolean) => (
      <AppFrame>
        <Page transparent={transparent}>
          <Text>Content</Text>
        </Page>
      </AppFrame>
    );
    const { container, rerender } = render(page(false));
    expect(screen.getByRole('main').style.backgroundColor).toBe(rgb(color['surface-page']));
    rerender(page(true));
    expect(screen.getByRole('main').style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      rgb(color['surface-canvas']),
    );
    rerender(page(false));
    expect(screen.getByRole('main').style.backgroundColor).toBe(rgb(color['surface-page']));
  });

  function ProductScreen() {
    return (
      <Page transparent>
        <Text>Content</Text>
      </Page>
    );
  }

  it.each([
    {
      wrapper: 'wrapped in a fragment',
      page: (
        <>
          <Page transparent>
            <Text>Content</Text>
          </Page>
          <Text>More content</Text>
        </>
      ),
    },
    { wrapper: 'wrapped in a product component', page: <ProductScreen /> },
    {
      wrapper: 'nested inside another Page',
      page: (
        <Page>
          <Page transparent>
            <Text>Content</Text>
          </Page>
        </Page>
      ),
    },
  ])('a transparent Page $wrapper exposes the canvas', ({ page }) => {
    render(<AppFrame>{page}</AppFrame>);
    expect(screen.getByRole('main').style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });

  it('keeps the canvas clear while any transparent Page is mounted', () => {
    const frame = (first: boolean, second: boolean) => (
      <AppFrame>
        <Page>
          <Text>Default page</Text>
        </Page>
        {first && (
          <Page transparent>
            <Text>First transparent page</Text>
          </Page>
        )}
        {second && (
          <Page transparent>
            <Text>Second transparent page</Text>
          </Page>
        )}
      </AppFrame>
    );
    const { rerender } = render(frame(true, false));
    const main = screen.getByRole('main');
    expect(main.style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    rerender(frame(true, true));
    rerender(frame(false, true));
    expect(main.style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    rerender(frame(false, false));
    expect(main.style.backgroundColor).toBe(rgb(color['surface-page']));
  });

  it('renders a transparent Page outside an AppFrame', () => {
    render(
      <Page transparent>
        <Text>Standalone content</Text>
      </Page>,
    );
    expect(screen.getByText('Standalone content')).toBeTruthy();
  });

  it('a toned action bar announces its status', () => {
    render(<ActionBar tone="success" status="Saved" />);
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });

  it('an action bar wraps a long primary onto its own line, still at the end', () => {
    render(<ActionBar secondary={<Button>Resend</Button>} primary={<Button>Continue</Button>} />);
    const row = screen.getByRole('button', { name: 'Continue' }).parentElement;
    expect(row?.parentElement?.style.flexWrap).toBe('wrap');
    expect(row?.style.marginInlineStart || row?.style.marginLeft).toBe('auto');
  });

  it('a full-width action bar keeps the secondary action and status above the primary', () => {
    const onPress = vi.fn();
    render(
      <ActionBar
        fullWidth
        secondary={<Button>Cancel</Button>}
        status="Saved"
        primary={<Button onPress={onPress}>Continue</Button>}
      />,
    );
    const primary = screen.getByRole('button', { name: 'Continue' });
    const row = primary.parentElement;
    expect(row?.style.width).toBe('100%');
    expect(row?.parentElement?.style.flexWrap).toBe('wrap');
    expect(row?.previousElementSibling?.textContent).toBe('Saved');
    expect(screen.getByRole('button', { name: 'Cancel' }).parentElement?.style.width).toBe('');
    fireEvent.click(primary);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('a sheet is a dialog with a level-2 title, and closes', () => {
    const onClose = vi.fn();
    render(
      <Sheet title="Delete note" onClose={onClose} closeLabel="Close">
        <Text>This can't be undone.</Text>
      </Sheet>,
    );
    fadeIn(screen.getByText("This can't be undone."));
    expect(screen.getByRole('dialog', { name: 'Delete note' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Delete note', level: 2 }).tagName).toBe('H2');
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement);
    expect(onClose).toHaveBeenCalled();
    cleanup();
    render(<Sheet open={false} title="Delete note" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a sheet shows the close button by default; without it the scrim and Esc still close', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Sheet title="Pick one" onClose={onClose} closeLabel="Close">
        <Text>Body</Text>
      </Sheet>,
    );
    fadeIn(screen.getByText('Body'));
    const inDialog = () => within(screen.getByRole('dialog')).queryByRole('button');
    expect(inDialog()?.getAttribute('aria-label')).toBe('Close');
    rerender(
      <Sheet title="Pick one" onClose={onClose} closeLabel="Close" closeButton={false}>
        <Text>Body</Text>
      </Sheet>,
    );
    expect(inDialog()).toBeNull();
    // The scrim is the one thing left named "Close" for screen readers.
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    // The modal answers Esc now that it has faded in.
    fireEvent.keyUp(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('a sheet with no title and no close button has no header and no empty heading', () => {
    render(
      <Sheet onClose={vi.fn()} closeLabel="Close" closeButton={false}>
        <Text>Body</Text>
      </Sheet>,
    );
    expect(screen.queryByRole('heading')).toBeNull();
    cleanup();
    render(<Sheet onClose={vi.fn()} closeLabel="Close" />);
    expect(screen.queryByRole('heading')).toBeNull();
    fadeIn(screen.getByRole('button', { name: 'Close' }));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('the top bar title is a level-2 heading, so the screen keeps the only h1', () => {
    const { container } = render(
      <AppFrame topBar={<TopBar title="Notes" />}>
        <Page>
          <Text variant="heading-1">Your notes</Text>
        </Page>
      </AppFrame>,
    );
    const h1s = container.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(h1s[0]?.textContent).toBe('Your notes');
    const title = screen.getByRole('heading', { name: 'Notes', level: 2 });
    expect(title.tagName).toBe('H2');
  });

  it('a top bar needs no title: no heading, the actions still sit in the banner', () => {
    render(
      <>
        <TopBar actions={<IconButton icon="settings" label="Settings" />} />
        <TopBar eyebrow="Notes" />
      </>,
    );
    expect(screen.queryByRole('heading')).toBeNull();
    expect(
      within(screen.getAllByRole('banner')[0] as HTMLElement).getByRole('button'),
    ).toBeTruthy();
    expect(screen.getByText('Notes')).toBeTruthy();
  });

  it('right-to-left: the top bar words take the reading direction', () => {
    render(
      <DirectionProvider dir="rtl">
        <TopBar eyebrow="Home" title="Settings" />
      </DirectionProvider>,
    );
    expect(screen.getByText('Settings').getAttribute('dir')).toBe('rtl');
    expect(screen.getByText('Home').getAttribute('dir')).toBe('rtl');
    cleanup();
    render(<TopBar title="Settings" />);
    expect(screen.getByText('Settings').getAttribute('dir')).toBe('ltr');
  });

  it('right-to-left: banner, status, field and sheet words take the reading direction; typing keeps its guess', () => {
    const chrome = ['Offline', 'Changes wait.', 'Saved', 'Name', 'As it should appear.', 'Rename'];
    const screenParts = (
      <>
        <Banner title="Offline">Changes wait.</Banner>
        <ActionBar status="Saved" />
        <TextField label="Name" value="Mia" help="As it should appear." />
        <Sheet title="Rename" />
      </>
    );
    render(<DirectionProvider dir="rtl">{screenParts}</DirectionProvider>);
    for (const words of chrome) expect(screen.getByText(words).getAttribute('dir')).toBe('rtl');
    expect(screen.getByLabelText('Name').getAttribute('dir')).toBe('auto');
    cleanup();
    render(screenParts);
    for (const words of chrome) expect(screen.getByText(words).getAttribute('dir')).toBe('ltr');
  });
});

describe('The phone breakpoint', () => {
  afterEach(() => setWidth(0));

  function Probe() {
    return <Text>{usePhone() ? 'phone' : 'wide'}</Text>;
  }
  const at = (width: number) => {
    setWidth(width);
    render(<Probe />);
    const word = screen.getByText(/phone|wide/).textContent;
    cleanup();
    return word;
  };

  it('is exported, so products stop copying 600', () => {
    expect(PHONE_BREAKPOINT).toBe(600);
  });

  it('usePhone: narrower than the breakpoint is a phone, the breakpoint itself is not', () => {
    expect(at(375)).toBe('phone');
    expect(at(PHONE_BREAKPOINT - 1)).toBe('phone');
    expect(at(PHONE_BREAKPOINT)).toBe('wide');
    expect(at(1024)).toBe('wide');
  });
});
