import { ApiCallError } from '@buffcore/sdk';
import { configure, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIn } from '../test/helpers.tsx';
import { ActionBar } from './ActionBar.tsx';
import { TopBar } from './AdminFrame.tsx';
import { AuditLine } from './AuditLine.tsx';
import { Badge } from './Badge.tsx';
import { Banner } from './Banner.tsx';
import { Button } from './Button.tsx';
import { Chip } from './Chip.tsx';
import { CopyButton } from './CopyButton.tsx';
import { DataList } from './DataList.tsx';
import { EnvBadge } from './EnvBadge.tsx';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { KV } from './KV.tsx';
import { Page, ScreenContext } from './Page.tsx';
import { Panel } from './Panel.tsx';
import { Rail } from './Rail.tsx';
import { Select } from './Select.tsx';
import { SettingRow } from './SettingRow.tsx';
import { Sheet } from './Sheet.tsx';
import { Switch } from './Switch.tsx';
import { EmptyState, ErrorState, Loading } from './states.tsx';
import { Tabs } from './Tabs.tsx';
import { TextField } from './TextField.tsx';

describe('core components', () => {
  it('Button: enabled, disabled and loading', () => {
    const onClick = vi.fn();
    renderIn(
      <>
        <Button onClick={onClick}>Save</Button>
        <Button disabled onClick={onClick}>
          Off
        </Button>
        <Button loading>Busy</Button>
        <Button variant="danger" icon="lock">
          Disable
        </Button>
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    const off = screen.getByRole('button', { name: 'Off' });
    expect(off).toHaveProperty('disabled', true);
    // Readable words at regular weight, edged like a control (3:1) on a muted surface.
    expect(off.style.color).toBe('var(--text-disabled)');
    expect(off.style.fontWeight).toBe('var(--weight-regular)');
    expect(off.style.border).toContain('var(--border-control)');
    const busy = screen.getByRole('button', { name: 'Busy' });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy).toHaveProperty('disabled', true);
    expect(busy.style.opacity).toBe(''); // the label keeps its full contrast
    expect(screen.getByRole('button', { name: 'Disable' }).querySelector('svg')).not.toBeNull();
  });

  it('IconButton: labelled, pressed and disabled', () => {
    renderIn(
      <>
        <IconButton icon="menu" label="Collapse" pressed />
        <IconButton icon="x" label="Close" disabled />
      </>,
    );
    const menu = screen.getByRole('button', { name: 'Collapse' });
    expect(menu.getAttribute('title')).toBe('Collapse');
    expect(menu.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveProperty('disabled', true);
  });

  it('Icon: decorative without a label, an image with one; directional icons mirror', () => {
    const { container } = renderIn(
      <>
        <Icon name="check" />
        <Icon name="chevron-right" label="Next" />
      </>,
    );
    const [plain, labelled] = container.querySelectorAll('svg');
    expect(plain?.getAttribute('aria-hidden')).toBe('true');
    expect(labelled?.getAttribute('role')).toBe('img');
    expect(labelled?.getAttribute('class')).toBe('ac-mirror');
  });

  it('Chip and Badge: tones and the honest service states', () => {
    renderIn(
      <>
        <Chip tone="brand">Owner</Chip>
        <Badge tone="success">On</Badge>
        <Badge status="healthy" />
        <Badge status="unknown" />
      </>,
    );
    expect(screen.getByText('Owner')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
    expect(screen.getByText('Healthy')).toBeTruthy();
    // Unknown is grey and dashed, never green.
    const unknown = screen.getByText('Unknown');
    expect(unknown.style.border).toContain('dashed');
    expect(unknown.style.background).toBe('transparent');
  });

  it('Banner: errors are alerts, others status; dismissable', () => {
    const onDismiss = vi.fn();
    renderIn(
      <>
        <Banner tone="error" title="Failed" />
        <Banner tone="success" onDismiss={onDismiss}>
          Saved
        </Banner>
      </>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Failed');
    expect(screen.getByRole('status').textContent).toContain('Saved');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('CopyButton copies the text', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderIn(<CopyButton text="ABCD-EFGH" label="Copy" copiedLabel="Copied" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith('ABCD-EFGH');
  });
});

describe('forms', () => {
  it('TextField: labelled; help; error marks it invalid', () => {
    const onChange = vi.fn();
    renderIn(
      <>
        <TextField label="Email" value="" onChange={onChange} help="Their sign-in email" />
        <TextField label="Uses" value="0" error="Enter a whole number" />
      </>,
    );
    const email = screen.getByLabelText('Email');
    fireEvent.change(email, { target: { value: 'a@b.test' } });
    expect(onChange).toHaveBeenCalledWith('a@b.test');
    expect(screen.getByText('Their sign-in email')).toBeTruthy();
    const uses = screen.getByLabelText('Uses');
    expect(uses.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a whole number').id).toBe(uses.getAttribute('aria-describedby'));
  });

  it('TextField type="date": a day in, a day out, with min and max passed through', () => {
    const onChange = vi.fn();
    renderIn(
      <TextField
        label="Day"
        type="date"
        value="2026-10-13"
        min="2026-10-01"
        max="2026-12-31"
        onChange={onChange}
      />,
    );
    const day = screen.getByLabelText('Day') as HTMLInputElement;
    expect(day.type).toBe('date');
    expect(day.value).toBe('2026-10-13');
    expect(day.min).toBe('2026-10-01');
    expect(day.max).toBe('2026-12-31');
    fireEvent.change(day, { target: { value: '2026-10-14' } });
    expect(onChange).toHaveBeenCalledWith('2026-10-14');
  });

  it('Select: picks an option; a hidden label still names it', () => {
    const onChange = vi.fn();
    renderIn(
      <Select
        label="Theme"
        labelHidden
        value="neutral"
        onChange={onChange}
        options={[
          { value: 'neutral', label: 'Neutral' },
          { value: 'soft', label: 'Soft' },
        ]}
      />,
    );
    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'soft' } });
    expect(onChange).toHaveBeenCalledWith('soft');
  });

  it('Switch and SettingRow: on, off and disabled', () => {
    const onChange = vi.fn();
    renderIn(
      <>
        <SettingRow label="Support" help="Reads notes" first>
          <Switch label="Support" on={false} onChange={onChange} />
        </SettingRow>
        <Switch label="Owner" on disabled />
      </>,
    );
    const support = screen.getByRole('switch', { name: 'Support' });
    expect(support.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(support);
    expect(onChange).toHaveBeenCalledWith(true);
    expect(screen.getByText('Reads notes')).toBeTruthy();
    const owner = screen.getByRole('switch', { name: 'Owner' });
    expect(owner.getAttribute('aria-checked')).toBe('true');
    expect(owner).toHaveProperty('disabled', true);
    // Disabled, it turns grey but keeps its edge at full strength.
    const track = owner.firstElementChild as HTMLElement;
    expect(track.style.opacity).toBe('');
    expect(track.style.background).toBe('var(--surface-pressed)');
    expect(track.style.border).toContain('var(--border-control)');
  });

  it('Switch shows its label: beside itself alone, once in a SettingRow', () => {
    const onChange = vi.fn();
    renderIn(
      <>
        <SettingRow label="Support">
          <Switch label="Support" onChange={vi.fn()} />
        </SettingRow>
        <Switch label="Weekly digest" onChange={onChange} />
      </>,
    );
    // The row's label is the only visible "Support"; the lone switch shows its own words.
    expect(screen.getAllByText('Support')).toHaveLength(1);
    const words = screen.getByText('Weekly digest');
    expect(words.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(words);
    expect(onChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole('switch', { name: 'Weekly digest' })).toBeTruthy();
  });
});

describe('data', () => {
  const rows = [
    { id: 'b', cells: [{ v: 'Beta' }, { v: 2 }] },
    { id: 'a', cells: [{ v: 'Alpha' }, { v: 10 }] },
  ];
  const cols = [{ k: 'Name' }, { k: 'Count', end: true }];

  it('DataList: rows, sorting and opening a row', () => {
    const onRow = vi.fn();
    renderIn(<DataList label="Things" cols={cols} rows={rows} onRow={onRow} selected="a" />);
    const names = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent);
    expect(names()).toEqual(['Beta2', 'Alpha10']);
    fireEvent.click(screen.getByRole('button', { name: 'Count' }));
    expect(names()).toEqual(['Beta2', 'Alpha10']);
    expect(screen.getAllByRole('columnheader')[1]?.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(names()).toEqual(['Alpha10', 'Beta2']);
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(names()).toEqual(['Beta2', 'Alpha10']);
    const alpha = screen
      .getAllByRole('row')
      .find((r) => r.textContent === 'Alpha10') as HTMLElement;
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(alpha, { key: 'Enter' });
    fireEvent.click(alpha);
    expect(onRow).toHaveBeenCalledTimes(2);
  });

  it('DataList: says so when empty', () => {
    renderIn(<DataList cols={cols} rows={[]} empty="Nothing yet." />);
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
  });

  it('Panel, KV and Tabs', () => {
    const onChange = vi.fn();
    renderIn(
      <Panel title="Details">
        <KV items={[['Release', 'dev']]} />
        <Tabs
          label="Status"
          tabs={[
            ['open', 'Open'],
            ['resolved', 'Resolved'],
          ]}
          value="open"
          onChange={onChange}
        />
      </Panel>,
    );
    expect(screen.getByRole('heading', { name: 'Details' })).toBeTruthy();
    expect(screen.getByText('Release').tagName).toBe('DT');
    expect(screen.getByRole('tab', { name: 'Open' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Resolved' }));
    expect(onChange).toHaveBeenCalledWith('resolved');
  });
});

describe('frame', () => {
  it('EnvBadge: development is loud, production quiet', () => {
    renderIn(
      <>
        <EnvBadge env="development" />
        <EnvBadge env="production" />
      </>,
    );
    expect(screen.getByText('Development').style.background).toBe('var(--attention-solid)');
    expect(screen.getByText('Production').style.background).toBe('var(--surface-sunken)');
  });

  it('Rail: current screen, and out-of-role screens disabled with the reason', () => {
    const onGo = vi.fn();
    renderIn(
      <Rail
        label="Console"
        current="admin.operators"
        onGo={onGo}
        sections={[
          {
            key: 'admin',
            title: 'Admin',
            items: [
              { id: 'admin.operators', label: 'Operators', icon: 'users' },
              {
                id: 'admin.audit',
                label: 'Audit log',
                icon: 'file-text',
                disabledReason: 'Needs Owner',
              },
            ],
          },
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: /Operators/ }).getAttribute('aria-current')).toBe(
      'page',
    );
    const audit = screen.getByRole('button', { name: /Audit log/ });
    expect(audit.getAttribute('aria-disabled')).toBe('true');
    expect(audit.getAttribute('title')).toContain('Needs Owner');
    fireEvent.click(audit);
    fireEvent.click(screen.getByRole('button', { name: /Operators/ }));
    expect(onGo).toHaveBeenCalledExactlyOnceWith('admin.operators');
  });

  it('Rail collapsed: icons only, each still named', () => {
    renderIn(
      <Rail
        label="Console"
        collapsed
        onGo={() => undefined}
        sections={[
          { key: 'a', title: 'Admin', items: [{ id: 'x', label: 'Operators', icon: 'users' }] },
        ]}
      />,
    );
    expect(screen.queryByText('Admin')).toBeNull();
    expect(screen.getByRole('button', { name: 'Operators' })).toBeTruthy();
  });

  it('TopBar: product, environment and the rail toggle', () => {
    const onToggle = vi.fn();
    renderIn(
      <TopBar
        product="playground"
        env="development"
        railCollapsed={false}
        onToggleRail={onToggle}
      />,
    );
    expect(screen.getByText('playground')).toBeTruthy();
    expect(screen.getByText('Development')).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Collapse the menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalled();
  });

  it('Page: title and crumbs from the screen; the audit line on sensitive reads', () => {
    renderIn(
      <ScreenContext.Provider
        value={{ crumbs: ['Playground', 'Notes'], title: 'Notes', audit: true }}
      >
        <Page actionBar={<ActionBar primary={<Button>Add</Button>} status="Saved" />}>
          <p>Body</p>
        </Page>
      </ScreenContext.Provider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Notes' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Where you are' }).textContent).toContain(
      'Playground',
    );
    expect(screen.getByRole('note').textContent).toBe('This view is recorded in the audit log.');
    expect(screen.getByRole('button', { name: 'Add' })).toBeTruthy();
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('Page: the margin is the second column, beside the page and its action bar', () => {
    renderIn(
      <Page title="Review" margin={<p>Preview</p>} actionBar={<ActionBar primary="Approve" />}>
        <p>Body</p>
      </Page>,
    );
    const aside = screen.getByRole('complementary');
    expect(aside.textContent).toBe('Preview');
    expect(aside.style.gridColumn).toMatch(/^2( \/ auto)?$/);
    expect(aside.style.gridRow).toBe('1 / 3');
    // The page keeps the wide first column.
    expect(aside.parentElement?.style.gridTemplateColumns).toBe(
      'minmax(0,1fr) var(--width-margin)',
    );
  });

  it('Page: explicitly clears the main surface when transparent', () => {
    const { rerender } = renderIn(<Page title="Review" />);
    expect(screen.getByRole('main').style.background).toBe('');
    rerender(<Page title="Review" transparent />);
    expect(screen.getByRole('main').style.background).toBe('transparent');
  });

  it('ActionBar: a full-width primary action stretches in a row of its own', () => {
    const onClick = vi.fn();
    const action = <Button onClick={onClick}>Continue</Button>;
    const { rerender } = renderIn(<ActionBar fullWidth primary={action} />);
    const primary = screen.getByRole('button', { name: 'Continue' });
    expect(primary.parentElement?.style.display).toBe('grid');
    expect(primary.parentElement?.style.flexBasis).toBe('100%');
    expect(primary.parentElement?.parentElement?.childElementCount).toBe(1);
    fireEvent.click(primary);
    expect(onClick).toHaveBeenCalledOnce();
    rerender(
      <ActionBar fullWidth secondary={<Button>Cancel</Button>} status="Saved" primary={action} />,
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByText('Saved')).toBeTruthy();
    rerender(<ActionBar primary={action} />);
    expect(screen.getByRole('button', { name: 'Continue' }).parentElement?.style.flexBasis).toBe(
      '',
    );
  });

  it('Page without a sensitive read has no audit line; AuditLine takes its own text', () => {
    renderIn(
      <>
        <Page title="Errors" />
        <AuditLine>Recorded</AuditLine>
      </>,
    );
    expect(screen.getByRole('note').textContent).toBe('Recorded');
  });

  it('Sheet: named dialog; Escape and the close button close it', () => {
    const onClose = vi.fn();
    renderIn(
      <Sheet title="Add an operator" onClose={onClose} footer={<Button>Continue</Button>}>
        <p>Form</p>
      </Sheet>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Add an operator' });
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  describe('focus', () => {
    // The button that opened the sheet, focused as it would be after a click.
    let opener: HTMLButtonElement;
    beforeEach(() => {
      opener = document.createElement('button');
      document.body.append(opener);
      opener.focus();
    });
    afterEach(() => opener.remove());

    const sheet = (autoFocus: boolean) => (
      <Sheet title="Add an operator" onClose={vi.fn()}>
        <TextField label="Email" autoFocus={autoFocus} />
      </Sheet>
    );

    it('a field marked autoFocus keeps focus, so the first keystrokes land in it', () => {
      const { unmount } = renderIn(sheet(true));
      // Keystrokes go to the focused element: it must be the field, not the dialog around it.
      expect(document.activeElement).toBe(screen.getByLabelText('Email'));
      unmount();
      // Closing hands focus back to what opened the sheet.
      expect(document.activeElement).toBe(opener);
    });

    it('keeps the field focused in development, where React runs the effect twice', () => {
      // The console's root is a StrictMode; the Testing Library puts one around the whole tree.
      configure({ reactStrictMode: true });
      try {
        renderIn(sheet(true));
        expect(document.activeElement).toBe(screen.getByLabelText('Email'));
      } finally {
        configure({ reactStrictMode: false });
      }
    });

    it('without an autofocus field the dialog takes focus', () => {
      const { unmount } = renderIn(sheet(false));
      expect(document.activeElement).toBe(screen.getByRole('dialog'));
      unmount();
      expect(document.activeElement).toBe(opener);
    });
  });
});

describe('states', () => {
  it('Loading, empty and error (message from the key, the request ID, try again)', () => {
    const onRetry = vi.fn();
    renderIn(
      <>
        <Loading />
        <EmptyState title="No operators yet." />
        <ErrorState
          error={
            new ApiCallError(403, {
              code: 'forbidden',
              messageKey: 'core.errors.forbidden',
              requestId: 'req-1',
            })
          }
          onRetry={onRetry}
        />
        <ErrorState error={new TypeError('Failed to fetch')} />
      </>,
    );
    expect(screen.getByRole('status').textContent).toBe('Loading…');
    expect(screen.getByText('No operators yet.')).toBeTruthy();
    const [forbidden, offline] = screen.getAllByRole('alert');
    expect(forbidden?.textContent).toContain("You don't have access to this.");
    expect(forbidden?.textContent).toContain('req-1');
    expect(offline?.textContent).toContain('We can’t reach the API');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('an error whose key the console lacks shows the server’s sentence; one it has shows its own', () => {
    renderIn(
      <>
        <ErrorState
          error={
            new ApiCallError(409, {
              code: 'set_state',
              messageKey: 'content.errors.setState.published',
              message: 'This set is published. Publish a new set.',
            })
          }
        />
        <ErrorState
          error={
            new ApiCallError(403, {
              code: 'forbidden',
              messageKey: 'core.errors.forbidden',
              message: 'The server’s own words',
            })
          }
        />
      </>,
    );
    const [module, core] = screen.getAllByRole('alert');
    expect(module?.textContent).toContain('This set is published. Publish a new set.');
    expect(core?.textContent).toContain("You don't have access to this.");
    expect(core?.textContent).not.toContain('server’s own words');
  });
});
