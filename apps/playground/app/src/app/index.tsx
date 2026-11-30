import { errorText, useShell, useUnreadCount } from '@buffcore/app-shell';
import { readContent } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { router } from 'expo-router';
import { useState } from 'react';
import { createNote, listNotes } from '../../../src/modules/notes/contract.ts';
import { NotesView } from '../screens/NotesView.tsx';
import { useSuggestTitle } from '../titles/use-suggest-title.ts';

/**
 * Notes: the tip of the day (the published `tip/welcome` in the reader's language; none while
 * nothing is published), the list, and writing a note (the API returns it with an AI-suggested
 * title), and "Suggest a title": AI's title for what the member typed, streamed back. A member
 * also has the bell and their account; a profile on a shared device writes without AI, and "Not
 * me" goes back to who's using the device.
 */
export default function Notes() {
  const t = useT();
  const { api, mode, switchProfile } = useShell();
  const member = mode === 'member';
  const tip = useRoute(api, readContent, { params: { kind: 'tip', key: 'welcome' } });
  const notes = useRoute(api, listNotes, { query: { limit: 25 } });
  const create = useAction(api, createNote, [listNotes.path]);
  const [draft, setDraft] = useState('');
  const suggestTitle = useSuggestTitle(draft);
  const unread = useUnreadCount();
  const error = notes.error ?? create.error;
  return (
    <NotesView
      tip={notes.data && notes.data.items.length === 0 ? tipText(tip.data?.content) : undefined}
      notes={notes.data?.items ?? []}
      loading={notes.isPending}
      draft={draft}
      onDraft={setDraft}
      saving={create.isPending}
      onSave={() => create.mutate({ body: { body: draft } }, { onSuccess: () => setDraft('') })}
      status={
        create.data &&
        (member
          ? t('playground.notes.saved', { title: create.data.title })
          : t('playground.notes.savedProfile'))
      }
      error={error ? errorText(error, t) : undefined}
      onRetry={
        notes.error
          ? () => void notes.refetch()
          : create.error
            ? () => create.mutate({ body: { body: draft } })
            : undefined
      }
      showEmpty={!notes.error}
      onSettings={() => router.push('/settings')}
      {...(member
        ? {
            suggestTitle,
            unread,
            onNotifications: () => router.push('/account/notifications'),
            onAccount: () => router.push('/account'),
          }
        : { profile: { onNotMe: switchProfile } })}
    />
  );
}

/** A tip's words (the `tip` kind's schema: `{ text }`). */
const tipText = (content: Record<string, unknown> | undefined) =>
  typeof content?.text === 'string' ? content.text : undefined;
