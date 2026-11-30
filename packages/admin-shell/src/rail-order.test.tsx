// The grouped rail as built: the order (ungrouped first, then the product's and extensions' own
// groups, then BuffCore's), an extension joining a core group, folded, and on a phone.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAdmin } from './admin.tsx';
import { Page } from './components/Page.tsx';
import { defineAdminExtension, inRailOrder } from './extensions.ts';
import type { AdminSection } from './registry.ts';
import { RailScene } from './shell/scenes.tsx';
import { fakeFetch, owner, product, renderIn } from './test/helpers.tsx';

const Empty = () => <Page>Empty</Page>;
const section = (key: string, group?: string): AdminSection => ({
  key,
  ...(group ? { group } : {}),
  items: [{ key, path: `/ext/${key}`, label: `${key}.rail`, screen: Empty }],
});
const keys = (sections: readonly AdminSection[]) => sections.map((s) => s.key);

describe('inRailOrder', () => {
  const core = [
    section('people', 'members'),
    section('inbox', 'members'),
    section('ops', 'system'),
  ];

  it('keeps ungrouped sections first, where they were; core groups last', () => {
    expect(keys(inRailOrder([section('overview'), section('mine')], core))).toEqual([
      'overview',
      'mine',
      'people',
      'inbox',
      'ops',
    ]);
  });

  it('puts own groups in the order first named, each together, before BuffCore’s', () => {
    const added = [
      section('overview'),
      section('workers', 'infra'),
      section('plans', 'business'),
      section('loose'),
      section('queue', 'infra'),
    ];
    expect(keys(inRailOrder(added, core))).toEqual([
      'overview',
      'loose',
      'workers',
      'queue',
      'plans',
      'people',
      'inbox',
      'ops',
    ]);
  });

  it('adds a section naming a core group to that group’s end', () => {
    const added = [section('vault', 'system'), section('box', 'members')];
    expect(keys(inRailOrder(added, core))).toEqual(['people', 'inbox', 'box', 'ops', 'vault']);
  });
});

function start() {
  window.history.replaceState(null, '', '/ext/vault');
  const vault = defineAdminExtension({
    key: 'vault',
    sections: [
      {
        key: 'vault',
        group: 'admin.rail.group.system',
        items: [{ key: 'all', path: '/ext/vault', label: 'vault.rail', screen: Empty }],
      },
    ],
    catalog: { en: { 'vault.rail': 'Vault' } },
  });
  const box = defineAdminExtension({
    key: 'box',
    sections: [section('box')],
    catalog: { en: { 'box.rail': 'Boxes' } },
  });
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product,
    fetch: fakeFetch({ 'GET /v1/me': () => ({ body: owner }) }).fetch,
    extensions: [vault, box],
  });
  render(<Admin />);
}

describe('The console’s grouped rail', () => {
  it('shows Members, Product and System; an extension joins System’s end; ungrouped stay first', async () => {
    start();
    const rail = await screen.findByRole('navigation', { name: 'Console' });
    await within(rail).findByText('Vault');
    expect(
      within(rail)
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Members', 'Product', 'System']);
    const labels = within(rail)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(labels.slice(0, 2)).toEqual(['Overview', 'Boxes']);
    expect(labels.at(-2)).toBe('Environment');
    expect(labels.at(-1)).toBe('Vault');
  });

  it('folded, shows a line for each group and no headings', async () => {
    start();
    const rail = await screen.findByRole('navigation', { name: 'Console' });
    await within(rail).findByText('Vault');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the menu' }));
    expect(within(rail).queryAllByRole('heading')).toHaveLength(0);
    expect(rail.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(3);
  });
});

describe('The rail on a phone', () => {
  const sections = [
    { key: 'overview', items: [{ id: 'o', label: 'Overview', icon: 'eye' as const }] },
    {
      key: 'people',
      group: 'admin.rail.group.members',
      title: 'admin.rail.people',
      items: [{ id: 'a', label: 'admin.rail.accounts', icon: 'users' as const }],
    },
    {
      key: 'ops',
      group: 'admin.rail.group.system',
      items: [{ id: 's', label: 'admin.rail.status', icon: 'circle-check' as const }],
    },
  ];

  it('folded, a line between groups; open, each group’s heading in the operator’s words', () => {
    const folded = renderIn(<RailScene product="p" sections={sections} current="a" collapsed />);
    expect(screen.queryAllByRole('heading', { name: 'Members' })).toHaveLength(0);
    expect(folded.container.querySelectorAll('nav span[aria-hidden="true"]')).toHaveLength(2);
    folded.unmount();
    renderIn(<RailScene product="p" sections={sections} current="a" />);
    const rail = screen.getByRole('navigation', { name: 'Console' });
    expect(
      within(rail)
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Members', 'System']);
  });
});
