// "Your sign-in" and an Owner's reset (prototypes until approved): passkeys none, one and two;
// adding only once two-step sign-in is on; the question before removing one; the reset only for
// others. English and en-XA.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { OperatorsResetScene } from '../operators/scenes.tsx';
import type { Operator } from '../operators/types.ts';
import { YourSignInScene, type YourSignInSceneProps } from './scenes.tsx';
import type { Passkey } from './types.ts';
import { YourSignInView, type YourSignInViewProps } from './YourSignInView.tsx';

const laptop: Passkey = {
  id: 'p1',
  name: 'Work laptop',
  createdAt: '2026-10-02T09:00:00.000Z',
  lastUsedAt: '2026-10-29T08:12:00.000Z',
};
const phone: Passkey = {
  id: 'p2',
  name: 'Phone',
  createdAt: '2026-10-05T18:30:00.000Z',
  lastUsedAt: null,
};

const page: YourSignInViewProps = {
  product: 'playground',
  policy: 'offer',
  twoFactor: { enabled: true, backupCodesLeft: 8 },
  passkeys: [],
  onAdd: () => {},
  onRemove: () => {},
  onSetUpTwoStep: () => {},
};

describe('Your sign-in', () => {
  it('with no passkey, says how you sign in now and offers to add one', () => {
    const onAdd = vi.fn();
    renderIn(<YourSignInView {...page} onAdd={onAdd} />);
    expect(
      screen.getByText(/You have no passkey yet. You sign in with your password/),
    ).toBeTruthy();
    expect(screen.getByText('8 backup codes left')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    expect(onAdd).toHaveBeenCalled();
  });

  it('shows no add button where the page cannot have passkeys, and the rest as before', () => {
    renderIn(<YourSignInView {...page} passkeys={[laptop]} canAdd={false} />);
    expect(screen.queryByRole('button', { name: 'Add a passkey' })).toBeNull();
    expect(screen.getByText('Work laptop')).toBeTruthy();
  });

  it('with one, asks for a second so losing it never locks you out', () => {
    renderIn(<YourSignInView {...page} passkeys={[laptop]} />);
    expect(screen.getByText('Work laptop')).toBeTruthy();
    expect(screen.getByText(/Add a second/)).toBeTruthy();
    expect(screen.getByText(/Not used yet|Last used/)).toBeTruthy();
  });

  it('with two, lists both, and says which was never used', () => {
    const onRemove = vi.fn();
    renderIn(<YourSignInView {...page} passkeys={[laptop, phone]} onRemove={onRemove} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(/Not used yet/)).toBeTruthy();
    expect(screen.queryByText(/Add a second/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Phone' }));
    expect(onRemove).toHaveBeenCalledWith(phone);
  });

  it('without two-step sign-in, does not add a passkey and says to set that up first', () => {
    const onSetUpTwoStep = vi.fn();
    renderIn(
      <YourSignInView
        {...page}
        twoFactor={{ enabled: false, backupCodesLeft: 0 }}
        onSetUpTwoStep={onSetUpTwoStep}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Add a passkey' })).toBeNull();
    expect(screen.getByText(/Set up two-step sign-in first/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Set up two-step sign-in' }));
    expect(onSetUpTwoStep).toHaveBeenCalled();
  });

  it('with require and none, says you cannot sign in without one', () => {
    renderIn(<YourSignInView {...page} policy="require" />);
    expect(screen.getByText(/without one you can’t sign in/)).toBeTruthy();
  });
});

const scene = (over: Partial<YourSignInSceneProps>): YourSignInSceneProps => ({
  product: 'playground',
  policy: 'offer',
  twoFactor: { enabled: true, backupCodesLeft: 8 },
  passkeys: [laptop, phone],
  ...over,
});

describe('adding and removing a passkey', () => {
  it('names the passkey in a sheet, and waits for the browser', () => {
    const asking = renderIn(
      <YourSignInScene {...scene({ adding: { name: 'Work laptop', state: 'idle' } })} />,
    );
    const sheet = screen.getByRole('dialog', { name: 'Add a passkey' });
    expect(within(sheet).getByLabelText('Name this passkey')).toBeTruthy();
    asking.unmount();
    renderIn(<YourSignInScene {...scene({ adding: { name: 'Work laptop', state: 'waiting' } })} />);
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('asks before removing, saying what stops and what is left', () => {
    renderIn(<YourSignInScene {...scene({ removing: 'p2' })} />);
    const ask = screen.getByRole('dialog', { name: 'Remove “Phone”?' });
    expect(within(ask).getByText(/stops signing you in/)).toBeTruthy();
    expect(within(ask).getByText('You keep 1 other passkey.')).toBeTruthy();
    expect(within(ask).getByText(/Add the passkey again from this page/)).toBeTruthy();
  });

  it('warns when it is the last one and passkeys are required', () => {
    renderIn(
      <YourSignInScene {...scene({ policy: 'require', passkeys: [laptop], removing: 'p1' })} />,
    );
    const ask = screen.getByRole('dialog');
    expect(within(ask).getByText(/You will need a backup code/)).toBeTruthy();
  });

  it('is all translated in en-XA', () => {
    const when = [laptop.createdAt, laptop.lastUsedAt, phone.createdAt].map((d) =>
      formatDateTime('en', String(d)),
    );
    const names = ['playground', 'Work laptop', 'Phone', ...when];
    for (const over of [
      {},
      { removing: 'p2' },
      { adding: { name: 'Work laptop', state: 'failed' as const } },
      { policy: 'require' as const, passkeys: [] },
      { twoFactor: { enabled: false, backupCodesLeft: 0 } },
    ]) {
      const { container, unmount } = renderIn(<YourSignInScene {...scene(over)} />, 'en-XA');
      expect(plainEnglish(container.ownerDocument.body, names)).toEqual([]);
      unmount();
    }
  });
});

const ana: Operator = {
  userId: 'u2',
  name: 'Ana Rivera',
  email: 'ana@example.test',
  roles: ['support'],
  status: 'active',
  twoFactorEnabled: true,
  lastActiveAt: '2026-10-29T08:12:00.000Z',
} as Operator;
const olivia = { ...ana, userId: 'u1', name: 'Olivia Owner', roles: ['owner'] } as Operator;

describe('an Owner resetting another operator’s sign-in', () => {
  const list = {
    operators: [olivia, ana],
    availableRoles: ['owner', 'support'],
    selfId: 'u1',
  };

  it('shows the reset for another operator, and asks first', () => {
    renderIn(<OperatorsResetScene {...list} selectedId="u2" asking="u2" />);
    const ask = screen.getByRole('dialog', { name: 'Reset Ana Rivera’s sign-in?' });
    expect(within(ask).getByText(/passkeys and their two-step sign-in are removed/)).toBeTruthy();
    expect(within(ask).getByText(/This can’t be undone/)).toBeTruthy();
  });

  it('shows the operator’s passkeys and two-step state before the question', () => {
    renderIn(<OperatorsResetScene {...list} passkeyCounts={{ u2: 2 }} selectedId="u2" />);
    expect(screen.getByText('2 passkeys')).toBeTruthy();
    expect(screen.getByText('Passkeys')).toBeTruthy();
  });

  it('says Unknown, never None, when the passkey count is not given', () => {
    renderIn(<OperatorsResetScene {...list} selectedId="u2" />);
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(screen.queryByText('None')).toBeNull();
  });

  it('says plainly that an operator with no passkey has none, and what a reset then means', () => {
    renderIn(<OperatorsResetScene {...list} passkeyCounts={{ u2: 0 }} selectedId="u2" />);
    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.getByText(/has no passkey\. If they can’t get in/)).toBeTruthy();
  });

  it('does not let an Owner reset themselves', () => {
    renderIn(<OperatorsResetScene {...list} selectedId="u1" />);
    expect(screen.getByRole('button', { name: 'Reset sign-in' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.getByText(/You can’t reset your own sign-in/)).toBeTruthy();
  });

  it('is all translated in en-XA', () => {
    const { container } = renderIn(
      <OperatorsResetScene {...list} selectedId="u2" asking="u2" />,
      'en-XA',
    );
    expect(
      plainEnglish(container.ownerDocument.body, [
        'Ana Rivera',
        'Olivia Owner',
        'ana@example.test',
        'support',
        formatDateTime('en', String(ana.lastActiveAt)),
      ]),
    ).toEqual([]);
  });
});
