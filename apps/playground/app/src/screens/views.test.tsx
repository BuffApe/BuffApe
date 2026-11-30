import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.ts';
import es from '../i18n/es.json' with { type: 'json' };
import { AccountView } from './AccountView.tsx';
import { FirstNoteView } from './FirstNoteView.tsx';
import { NotesView } from './NotesView.tsx';

const html = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({ catalogs: [{ en, es }], locale });
  return renderToStaticMarkup(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const noop = () => {};
const notes = {
  notes: [],
  loading: false,
  draft: '',
  onDraft: noop,
  onSave: noop,
  saving: false,
  onSettings: noop,
};

describe('NotesView', () => {
  it("gives a member the bell with what's new, and their account", () => {
    const page = html(<NotesView {...notes} unread={3} onNotifications={noop} onAccount={noop} />);
    expect(page).toContain('3 new');
    expect(page).toContain('Your account');
    expect(page).toContain('Ask AI for a title, or save without one.');
    expect(page).not.toContain('Not me');
  });

  it('shows a plain bell while nothing is new', () => {
    const page = html(<NotesView {...notes} unread={0} onNotifications={noop} />);
    expect(page).toContain('Messages');
    expect(page).not.toContain('new');
  });

  it('gives a profile "Not me", and says its note is kept without AI', () => {
    const page = html(<NotesView {...notes} profile={{ onNotMe: noop }} />, 'es');
    expect(page).toContain('No soy yo');
    expect(page).toContain('Tu nota se guarda con las notas de tu familia.');
    expect(page).not.toContain('Tu cuenta');
  });

  it('shows a kept note with its title, its words and the day it was written', () => {
    const kept = [
      {
        id: '1',
        title: 'Groceries for Sunday',
        body: 'Rice, black beans and limes.',
        createdAt: '2026-10-25T17:42:00.000Z',
      },
    ];
    const page = html(<NotesView {...notes} notes={kept} />, 'es');
    expect(page).toContain('Groceries for Sunday');
    expect(page).toContain('Rice, black beans and limes.');
    expect(page).toContain('25 oct 2026');
  });

  it('says nothing is saved yet, and that the list is loading', () => {
    expect(html(<NotesView {...notes} />)).toContain('No notes yet.');
    expect(html(<NotesView {...notes} loading />)).toContain('Loading notes');
  });

  it('names a failed save and offers the list retry', () => {
    const page = html(<NotesView {...notes} error="Your note did not save." onRetry={noop} />);
    expect(page).toContain('Your note did not save.');
    expect(page).toContain('Try again');
  });

  it('confirms a save in the status, and says when AI named it', () => {
    expect(html(<NotesView {...notes} status="Saved. “Groceries” is in your notes." />)).toContain(
      'Saved. “Groceries” is in your notes.',
    );
    expect(
      html(<NotesView {...notes} status="Saved. AI suggested the title “Groceries”." />),
    ).toContain('Saved. AI suggested the title “Groceries”.');
  });
});

describe('AccountView', () => {
  const base = { unread: 0, onConsent: noop, onOpen: noop, onBack: noop };

  it("lists the profiles for their consent, and the account's places", () => {
    const profiles = [
      { id: '1', displayName: 'Ana Example' },
      { id: '2', displayName: 'Leo Example' },
    ];
    const page = html(<AccountView {...base} profiles={profiles} unread={2} />);
    for (const words of [
      'Ana Example',
      'Leo Example',
      'Set up a device',
      'Change the PIN',
      'Your data',
    ])
      expect(page).toContain(words);
    expect(page).toContain('2 new');
  });

  it('shows a given consent as given, and one not given yet as to read', () => {
    const profiles = [
      { id: '1', displayName: 'Ana Example', consented: true },
      { id: '2', displayName: 'Leo Example', consented: false },
    ];
    const page = html(<AccountView {...base} profiles={profiles} />);
    expect(page.match(/Consent given/g)).toHaveLength(1);
    expect(page.match(/Read the consent and agree to it/g)).toHaveLength(1);
    expect(html(<AccountView {...base} profiles={profiles} />, 'es')).toContain(
      'Consentimiento dado',
    );
  });

  it('says when there are no profiles yet, and nothing new', () => {
    const page = html(<AccountView {...base} profiles={[]} />, 'es');
    expect(page).toContain('Todavía no hay perfiles.');
    expect(page).toContain('Nada nuevo');
  });
});

describe('FirstNoteView', () => {
  it('welcomes the new person by name and offers the first note, in Spanish too', () => {
    const page = html(<FirstNoteView name="Kai Moreno" onWrite={noop} onLater={noop} />);
    expect(page).toContain('Welcome, Kai Moreno');
    expect(page).toContain('Write your first note');
    expect(html(<FirstNoteView name="Kai" onWrite={noop} onLater={noop} />, 'es')).toContain(
      'Escribe tu primera nota',
    );
  });
});
