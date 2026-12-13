import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { protoSample } from '../../app/prototype.ts';
import { compReads } from '../../app/prototype-comp.ts';
import { useServedComp } from '../../app/ServedComp.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { PrototypeComp } from './PrototypeComp.tsx';

const screens = [
  { key: 'comp/today', title: 'Today', light: 'blob:today' },
  { key: 'comp/list', title: 'Clients', light: 'blob:list' },
  { key: 'comp/detail', title: 'A client' },
];

it.each(['en', 'es'])('shows each screen beside its reference, or a placeholder (%s)', (locale) => {
  const onApprove = vi.fn();
  render(
    <LoopLocale locale={locale}>
      <PrototypeComp
        surface="desktop"
        width={1440}
        screens={screens}
        references={['blob:ref-1']}
        approved={false}
        onApprove={onApprove}
      />
    </LoopLocale>,
  );
  const today = screen.getByRole('region', { name: 'Today' });
  expect(within(today).getByRole('img', { name: 'Today' }).getAttribute('src')).toBe('blob:today');
  expect(within(today).getAllByRole('img')[1]?.getAttribute('src')).toBe('blob:ref-1');
  // No reference listed for the second and third screens: the neutral placeholder stands in.
  const list = screen.getByRole('region', { name: 'Clients' });
  expect(list.querySelector('[data-comp-placeholder]')).not.toBeNull();
  const detail = screen.getByRole('region', { name: 'A client' });
  expect(detail.querySelector('[data-comp-placeholder]')).not.toBeNull();
  expect(within(detail).queryByRole('img', { name: 'A client' })).toBeNull();
  const approve = screen.getByRole('button', {
    name: locale === 'es' ? 'Aprobar el aspecto' : 'Approve the look',
  });
  fireEvent.click(approve);
  expect(onApprove).toHaveBeenCalledOnce();
  expect(
    screen.getByText(
      locale === 'es'
        ? 'Di en el chat qué cambiar; el agente vuelve a dibujar las tres.'
        : 'Say what to change in the chat; the agent redraws the three.',
    ),
  ).toBeTruthy();
});

it('shows the approved state with no approve action', () => {
  render(
    <LoopLocale locale="en">
      <PrototypeComp
        surface="phone"
        width={390}
        screens={screens}
        references={[]}
        approved
        approvedBy="owner@example.test"
        onClose={() => {}}
      />
    </LoopLocale>,
  );
  expect(screen.queryByRole('button', { name: 'Approve the look' })).toBeNull();
  expect(screen.getByText('The look is approved.')).toBeTruthy();
  expect(screen.getByText(/Approved by owner@example.test/)).toBeTruthy();
  expect(screen.getByText('Drawn for phone, 390 px wide.')).toBeTruthy();
});

const reply = (approved: boolean) => ({
  surface: 'desktop' as const,
  width: 1440,
  screens: [{ key: 'comp/today', title: 'Today', light: 'screen-0-light' as const }],
  references: [],
  fingerprint: 'comp:abc',
  approved,
  approval: null,
});

function Served({ reads }: { reads: ReturnType<typeof compReads> }) {
  const slot = useServedComp(reads);
  return slot ? (
    <>
      {slot.open && slot.view}
      {!slot.open && slot.summary}
    </>
  ) : null;
}

it('posts the approval the person clicked, with the comp the page showed', async () => {
  const fetch = vi.fn(async (url: string) =>
    url.endsWith('/comp')
      ? new Response(JSON.stringify(reply(false)))
      : new Response(new Blob(['png'])),
  ) as unknown as typeof globalThis.fetch;
  const post = vi.fn(async () => ({}));
  globalThis.URL.createObjectURL ??= () => 'blob:x';
  globalThis.URL.revokeObjectURL ??= () => {};
  render(
    <LoopLocale locale="en">
      <Served reads={compReads(fetch, {}, post)} />
    </LoopLocale>,
  );
  const approve = await screen.findByRole('button', { name: 'Approve the look' });
  await act(async () => fireEvent.click(approve));
  expect(post).toHaveBeenCalledWith('/api/approve', { kind: 'comp', fingerprint: 'comp:abc' });
});

it('folds an approved comp to its summary until the person opens it', async () => {
  const fetch = vi.fn(async (url: string) =>
    url.endsWith('/comp')
      ? new Response(JSON.stringify(reply(true)))
      : new Response(new Blob(['png'])),
  ) as unknown as typeof globalThis.fetch;
  render(
    <LoopLocale locale="en">
      <Served reads={compReads(fetch, {}, vi.fn())} />
    </LoopLocale>,
  );
  const open = await screen.findByRole('button', { name: 'See the look' });
  expect(screen.queryByText('The look, on three screens')).toBeNull();
  fireEvent.click(open);
  await waitFor(() => expect(screen.getByText('The look, on three screens')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Back to the app' })).toBeTruthy();
});

it('asks which surface comes first on Structure and sends the answer', async () => {
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing plan');
  state.plan.structure = {
    rows: [{ section: 'Notes', screen: '/notes', who: 'members', place: 'app', main: true }],
    notes: ['Phone: tabs; wider: rail.'],
  };
  const post = vi.fn(async () => ({}));
  render(
    <LoopLocale locale="en">
      <StudioPages state={state} page="structure" actions={studioActions(post)} />
    </LoopLocale>,
  );
  const group = screen.getByRole('group', {
    name: 'Which screen size comes first: a computer or a phone?',
  });
  expect(within(group).getByRole('radio', { name: /Desktop/ })).toHaveProperty('checked', true);
  fireEvent.click(within(group).getByRole('radio', { name: /Phone/ }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/api/structure/surface', { surface: 'phone' }),
  );
});

it('never opens or lists a comp scene as the app screen', () => {
  const sample = protoSample(loopFacts(), 'C-001', {}, [
    { key: 'comp/home', title: 'Comp', surface: 'app' },
    { key: 'home', title: 'Home', surface: 'app' },
  ]);
  expect(sample.proto.scenes.app).toBe('home');
  expect(sample.proto.others.map((other) => other.scene)).toEqual(['home']);
});

it("shows a host's refusal where the look waits, in the host's words (HC1)", () => {
  render(
    <LoopLocale locale="en">
      <PrototypeComp
        surface="desktop"
        width={1440}
        screens={screens}
        references={[]}
        approved={false}
        why="Your host did not allow this approval."
        onApprove={() => {}}
      />
    </LoopLocale>,
  );
  expect(screen.getByText('Your host did not allow this approval.')).toBeTruthy();
});
