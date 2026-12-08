// The console's and the app's views, as HTML: every word from the catalogs, in English, Spanish
// and en-XA (no plain English left).
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import adminEn from './admin/i18n/en.ts';
import adminEs from './admin/i18n/es.json' with { type: 'json' };
import { WaitlistView } from './admin/WaitlistView.tsx';
import appEn from './app/i18n/en.ts';
import appEs from './app/i18n/es.json' with { type: 'json' };
import { WaitlistLaunchView } from './app/WaitlistLaunchView.tsx';
import { WaitlistStatusView } from './app/WaitlistStatusView.tsx';

const html = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({
    catalogs: [adminCatalog, { en: adminEn, es: adminEs }, { en: appEn, es: appEs }],
    locale,
    pseudo: true,
  });
  return renderToStaticMarkup(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const noop = () => {};
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ');

const launch = {
  productName: 'Launchpad',
  email: '',
  onEmail: noop,
  onJoin: noop,
  joining: false,
  website: '',
  onWebsite: noop,
};
const status = {
  productName: 'Launchpad',
  place: 12,
  waiting: 340,
  referrals: 2,
  referralLink: 'https://launchpad.test/waitlist?ref=k7m2q9xd',
  invited: false,
  onCopy: noop,
  onLeave: noop,
};
const summary = {
  waiting: 3,
  unconfirmed: 1,
  invited: 1,
  sources: [
    { source: null, joined: 3, invited: 1 },
    { source: 'newsletter', joined: 2, invited: 0 },
  ],
};
const entries = [
  {
    id: 'a',
    email: 'ada@example.test',
    source: 'newsletter',
    referrals: 2,
    joinedAt: '2026-10-20T09:00:00.000Z',
    confirmedAt: '2026-10-20T09:05:00.000Z',
    invitedAt: null,
  },
  {
    id: 'b',
    email: 'ben@example.test',
    source: null,
    referrals: 0,
    joinedAt: '2026-10-19T09:00:00.000Z',
    confirmedAt: null,
    invitedAt: null,
  },
  {
    id: 'c',
    email: 'cleo@example.test',
    source: null,
    referrals: 1,
    joinedAt: '2026-10-18T09:00:00.000Z',
    confirmedAt: '2026-10-18T09:01:00.000Z',
    invitedAt: '2026-10-21T10:00:00.000Z',
  },
];
const admin = { summary, entries, count: '2', onCount: noop, onInvite: noop };

describe('the launch page', () => {
  it('asks for an email address, notes a friend’s link, and says to check the inbox once joined', () => {
    const page = html(<WaitlistLaunchView {...launch} referred />);
    expect(page).toContain('Join the waitlist for Launchpad');
    expect(page).toContain('A friend shared their link with you');
    expect(html(<WaitlistLaunchView {...launch} joined />)).toContain('Check your email');
    expect(html(<WaitlistLaunchView {...launch} error="Too many tries" />)).toContain(
      'Too many tries',
    );
    expect(html(<WaitlistLaunchView {...launch} />, 'es')).toContain('Unirme a la lista');
  });
});

describe('the status page', () => {
  it('shows the place, the referrals and the link to share', () => {
    const page = html(<WaitlistStatusView {...status} />);
    expect(page).toContain('Number 12');
    expect(page).toContain('340 people waiting');
    expect(page).toContain('2 friends joined with your link.');
    expect(page).toContain(status.referralLink);
    expect(html(<WaitlistStatusView {...status} copied />)).toContain('Copied');
    expect(html(<WaitlistStatusView {...status} referrals={0} />, 'es')).toContain(
      'Todavía no se ha unido ningún amigo',
    );
  });

  it('says when they are invited, and when they left', () => {
    expect(html(<WaitlistStatusView {...status} invited place={null} />)).toContain(
      'You’re invited',
    );
    expect(html(<WaitlistStatusView {...status} left />)).toContain('You left the waitlist.');
    expect(html(<WaitlistStatusView {...status} error="Not found" />)).toContain('Not found');
  });
});

describe('the console', () => {
  it('shows the counts, the sources, the list with each status, and the batch to invite', () => {
    const page = html(<WaitlistView {...admin} invitedNow={2} />);
    expect(page).toContain('Invite 2 people');
    expect(page).toContain('2 people invited.');
    expect(page).toContain('Direct');
    expect(page).toContain('newsletter');
    for (const word of ['Waiting', 'Not confirmed', 'Invited']) expect(page).toContain(word);
    // More than wait can't be invited.
    expect(html(<WaitlistView {...admin} count="9" />)).toContain('>Invite<');
    expect(html(<WaitlistView {...admin} entries={[]} />, 'es')).toContain(
      'Todavía no se ha unido nadie.',
    );
  });

  it('shows the state it is given instead, and more on request', () => {
    expect(html(<WaitlistView {...admin} state={<p>Loading it</p>} />)).not.toContain('ada@');
    expect(html(<WaitlistView {...admin} hasMore onMore={noop} />)).toContain('Show more');
  });
});

describe('every word from the catalogs', () => {
  it('leaves no plain English in en-XA', () => {
    const shown = words(
      html(<WaitlistLaunchView {...launch} productName="X" referred />, 'en-XA') +
        html(<WaitlistStatusView {...status} productName="X" referralLink="" />, 'en-XA') +
        html(
          <WaitlistView {...admin} entries={[]} summary={{ ...summary, sources: [] }} />,
          'en-XA',
        ),
    );
    expect(shown).not.toMatch(/\b[A-Za-z]{3,}\b/);
  });
});
