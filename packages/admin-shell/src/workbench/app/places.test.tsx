import type { PlaceId, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { studioLater } from '../../../../../apps/playground/prototype/studio-later-sample.ts';
import { studioSample } from '../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { Place } from '../studio/frame/Place.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import { StudioLoop } from '../studio/loop/StudioLoop.tsx';
import type { LaterMoment } from '../studio/work/later.ts';
import { StudioLater } from '../studio/work/StudioLater.tsx';
import { mountStudio, StudioRoot } from './mount.tsx';
import { type HostParts, StudioPlaces } from './places.ts';

const state: StudioState = {
  product: { name: 'Local product', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};
const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
const api = async () => new Response(JSON.stringify(state));

function hosted(ui: ReactNode, parts: HostParts, facts = state) {
  return (
    <I18nProvider translator={translator}>
      <StudioPlaces state={facts} parts={parts} page="brief">
        {ui}
      </StudioPlaces>
    </I18nProvider>
  );
}

describe('host parts', () => {
  it('draws parts in registration order with their badge and current facts', () => {
    const first = vi.fn((facts: StudioState) => <p>{facts.product.name}</p>);
    const second = vi.fn(() => <p>Second part</p>);
    const parts = {
      'rail.end': [
        { id: 'first', label: 'Example host', draw: first },
        { id: 'second', draw: second },
      ],
    };
    const { container, rerender } = render(hosted(<Place id="rail.end" />, parts));
    expect(
      [...container.querySelectorAll('[data-host-part]')].map((el) =>
        el.getAttribute('data-host-part'),
      ),
    ).toEqual(['first', 'second']);
    expect(screen.getByText('Example host')).toBeTruthy();
    expect(first).toHaveBeenCalledWith(state, undefined);
    const next = { ...state, product: { ...state.product, name: 'Changed product' } };
    rerender(hosted(<Place id="rail.end" />, parts, next));
    expect(screen.getByText('Changed product')).toBeTruthy();
    expect(first).toHaveBeenLastCalledWith(next, undefined);
  });

  it('mountStudio accepts screen parts and replaces the entire frame', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    let unmount = () => {};
    await act(async () => {
      unmount = mountStudio(element, {
        token: 't',
        fetch: api,
        parts: {
          screen: [{ id: 'sign-in', label: 'Host', draw: (facts) => <p>{facts.product.name}</p> }],
          'rail.end': [{ id: 'unseen', draw: () => <p>Unseen</p> }],
        },
      });
    });
    expect(await screen.findByText('Host')).toBeTruthy();
    expect(screen.getByText('Local product')).toBeTruthy();
    expect(element.querySelector('[data-layout]')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByText('Unseen')).toBeNull();
    await act(async () => unmount());
    element.remove();
  });

  it('opens host pages from the rail, then returns to a built page', async () => {
    render(
      <StudioRoot
        token="t"
        fetch={api}
        parts={{
          page: [{ id: 'billing', label: 'Host billing', draw: () => <h1>Billing details</h1> }],
        }}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Host billing' }));
    expect(screen.getByRole('heading', { name: 'Billing details' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Brief/ }));
    expect(screen.queryByRole('heading', { name: 'Billing details' })).toBeNull();
  });

  it('appends host tabs and opens them in the main area', async () => {
    const draw = vi.fn(() => <h1>Host conversation</h1>);
    const facts = {
      ...state,
      plan: {
        brief: null,
        milestones: [],
        changes: [],
        journeys: [],
        brand: null,
      },
    };
    render(
      <StudioRoot
        token="t"
        fetch={async () => new Response(JSON.stringify(facts))}
        parts={{ 'tabs:brief': [{ id: 'conversation', label: 'Host discussion', draw }] }}
      />,
    );
    const tab = await screen.findByRole('tab', { name: 'Host discussion' });
    expect(draw).not.toHaveBeenCalled();
    fireEvent.click(tab);
    expect(screen.getByRole('heading', { name: 'Host conversation' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Host discussion' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Brief' }));
    expect(screen.queryByRole('heading', { name: 'Host conversation' })).toBeNull();
  });

  it('keeps host parts in the named frame regions', () => {
    const parts: HostParts = Object.fromEntries(
      ['rail.end', 'top.end', 'top.below', 'chat.end', 'side:brief'].map((id) => [
        id,
        [{ id, label: id, draw: () => <span>{`${id} content`}</span> }],
      ]),
    );
    const { container } = render(
      hosted(<StudioLoop moment="brief" sample={studioSample} layout="wide" />, parts),
    );
    expect(
      within(screen.getByRole('navigation', { name: 'The loop' })).getByText('rail.end content'),
    ).toBeTruthy();
    expect(container.querySelector('header [data-studio-place="top.end"]')).toBeTruthy();
    expect(
      container
        .querySelector('[data-studio-place="top.below"]')
        ?.parentElement?.contains(container.querySelector('header')),
    ).toBe(true);
    expect(
      container.querySelector('ol > li[data-studio-place="chat.end"]')?.closest('aside'),
    ).toBeTruthy();
    expect(container.querySelector('main [data-studio-place="side:brief"]')).toBeTruthy();
  });

  it.each([
    ['release', 'side:release'],
    ['proto-v1', 'side:prototype'],
    ['work', 'side:work'],
    ['agents', 'agents.end'],
    ['live', 'costs.end'],
    ['host', 'dialog:host'],
    ['brand-picked', 'approve:brand'],
    ['proto-v1', 'approve:prototype'],
    ['release', 'approve:release'],
    ['revision', 'approve:plan'],
    ['extadd', 'approve:money'],
    ['extadd', 'approve:data'],
  ] as const)('draws %s at %s', (moment, place) => {
    const ui = ['agents', 'proto-v1', 'brand-picked'].includes(moment) ? (
      <StudioLoop
        moment={moment as 'agents' | 'proto-v1' | 'brand-picked'}
        sample={studioSample}
        layout="wide"
      />
    ) : (
      <StudioLater moment={moment as LaterMoment} sample={studioLater} layout="wide" />
    );
    const { container } = render(
      hosted(ui, { [place]: [{ id: 'host', draw: () => <p>Added here</p> }] }),
    );
    expect(container.querySelector(`[data-studio-place="${place}"]`)).toBeTruthy();
  });

  it.each(['building', 'releases', 'servers'] as const)('passes the card on %s', (moment) => {
    const draw = vi.fn(() => null);
    const place = moment === 'building' ? 'card:change' : 'card:server';
    render(
      hosted(<StudioLater moment={moment} sample={studioLater} layout="wide" />, {
        [place]: [{ id: 'host', draw }],
      }),
    );
    const cards =
      moment === 'building'
        ? studioLater.work.building.cards
        : moment === 'releases'
          ? studioLater.releases.servers
          : studioLater.servers;
    expect(draw).toHaveBeenCalledTimes(cards.length);
    // A server card's subject is the server itself, as plain JSON, after the value parts always had.
    for (const card of cards)
      if (place === 'card:server') expect(draw).toHaveBeenCalledWith(state, card, card);
      else expect(draw).toHaveBeenCalledWith(state, card);
  });

  it('passes existing approval records and leaves missing records undefined', () => {
    const approval = {
      kind: 'brand' as const,
      signatures: [
        {
          by: 'Owner',
          at: '2026-11-03T00:00:00Z',
          commit: 'a'.repeat(40),
          fingerprint: 'brand',
        },
      ],
    };
    const facts = {
      ...state,
      plan: { brief: null, milestones: [], changes: [], journeys: [], brand: approval },
      versions: [
        {
          change: 'C-001',
          versions: [],
          approved: { version: 1, approval: { ...approval, kind: 'prototype' as const } },
        },
      ],
    };
    const draw = vi.fn(() => null);
    render(
      hosted(
        <>
          <Place id="approve:brand" />
          <Place id="approve:prototype" />
          <Place id="approve:data" />
        </>,
        {
          'approve:brand': [{ id: 'b', draw }],
          'approve:prototype': [{ id: 'p', draw }],
          'approve:data': [{ id: 'd', draw }],
        },
        facts,
      ),
    );
    expect(draw).toHaveBeenNthCalledWith(1, facts, approval);
    expect(draw).toHaveBeenNthCalledWith(2, facts, facts.versions[0]?.approved.approval);
    expect(draw).toHaveBeenNthCalledWith(3, facts, undefined);
  });

  it('has no markup without a host, including empty lists', () => {
    const { container, rerender } = render(<Place id="rail.end" />);
    expect(container.innerHTML).toBe('');
    rerender(hosted(<Place id="rail.end" />, { 'rail.end': [] }));
    expect(container.innerHTML).toBe('');
  });
});

// These are compile-time tests, checked by the package's typecheck.
const known: PlaceId = 'tabs:live';
// @ts-expect-error An unknown place must not be accepted.
const unknown: PlaceId = 'rail.start';
// @ts-expect-error Hosts may register only declared places.
const unknownParts: HostParts = { 'tabs:typo': [] };
void [known, unknown, unknownParts];
