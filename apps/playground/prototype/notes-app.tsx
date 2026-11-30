// Notes as the working app: the screens' real views wired to the store, with the timers a
// prototype needs to show waiting (a save, an AI title, the list loading, signing in). The
// journeys apply the same results at once, in `journeys.ts`. The build replaces the store and
// these timers with routes and actions; the views stay.

import type { PrototypeControls } from '@buffcore/app-shell/prototype';
import { SettingsView, SignInView } from '@buffcore/app-shell/prototype';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useEffect } from 'react';
import { FirstNoteView } from '../app/src/screens/FirstNoteView.tsx';
import { NotesView } from '../app/src/screens/NotesView.tsx';
import { manyNotes, oneNote } from './data/notes.ts';
import type { NotesState } from './seeds.ts';
import { seedFor } from './seeds.ts';
import { type NotesAction, type NotesPage, suggestedTitleFor, titleOf } from './store.ts';

export interface NotesAppProps {
  page: NotesPage;
  controls: PrototypeControls;
  dispatch: (action: NotesAction) => void;
  /** The product's languages, for Settings. */
  locales: readonly string[];
  /** A scene: no timers, so a screenshot never catches a half-finished wait. */
  live?: boolean;
}

/** A language's own name in the reader's language ("Spanish" / "español"). */
function languageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    return code;
  }
}

/** The screens' timers: a save, a title, a load and a sign-in each land after a short wait. */
function useTimers(page: NotesPage, dispatch: (action: NotesAction) => void, live: boolean) {
  useEffect(() => {
    if (!live || !page.saving) return;
    const timer = setTimeout(() => {
      if (page.limits.offline) {
        dispatch({ type: 'save-failed', reason: 'offline' });
        // The next try has a network again: a person's retry can succeed after the error.
        dispatch({ type: 'online' });
      } else if (page.limits.saveFails) dispatch({ type: 'save-failed', reason: 'failed' });
      else dispatch({ type: 'saved' });
    }, 700);
    return () => clearTimeout(timer);
  }, [live, page.saving, page.limits.offline, page.limits.saveFails, dispatch]);

  useEffect(() => {
    if (!live || page.suggestion !== 'busy') return;
    const timer = setTimeout(
      () => dispatch({ type: 'suggested', title: suggestedTitleFor(page.draft) }),
      600,
    );
    return () => clearTimeout(timer);
  }, [live, page.suggestion, page.draft, dispatch]);

  useEffect(() => {
    if (!live || !page.loading) return;
    const timer = setTimeout(() => {
      if (page.limits.loadFails) dispatch({ type: 'load-failed' });
      else dispatch({ type: 'loaded', notes: manyNotes });
    }, 900);
    return () => clearTimeout(timer);
  }, [live, page.loading, page.limits.loadFails, dispatch]);

  useEffect(() => {
    if (!live || !page.signIn.busy) return;
    const timer = setTimeout(() => dispatch({ type: 'signed-in', notes: oneNote }), 700);
    return () => clearTimeout(timer);
  }, [live, page.signIn.busy, dispatch]);
}

/** The Notes screen of a page, with the words its states need. */
export function NotesScreen({ page, dispatch }: Pick<NotesAppProps, 'page' | 'dispatch'>) {
  const t = useT();
  const error = page.loadError
    ? t('playground.notes.loadFailed')
    : page.saveError === 'offline'
      ? t('playground.notes.offline')
      : page.saveError
        ? t('playground.notes.saveFailed')
        : undefined;
  const status = page.saved
    ? t(page.savedByAi ? 'playground.notes.saved' : 'playground.notes.savedPlain', {
        title: page.saved,
      })
    : undefined;
  const suggestTitle = {
    state: page.suggestion === 'busy' ? ('thinking' as const) : ('idle' as const),
    ...(page.suggestion === 'off' ? { notice: 'ai_off' as const } : {}),
    ...(page.suggestion === 'ready' && page.suggestedTitle
      ? { title: page.suggestedTitle }
      : page.suggestion === 'off' && page.draft.trim()
        ? { title: titleOf(page.draft) }
        : {}),
    disabled: !page.draft.trim() || page.suggestion === 'off',
    onPress: () => dispatch({ type: 'suggest' }),
  };
  return (
    <NotesView
      tip={
        page.notes.length === 0 && !page.loading && !page.loadError
          ? (page.tip ?? undefined)
          : undefined
      }
      notes={page.notes}
      loading={page.loading}
      draft={page.draft}
      onDraft={(value) => dispatch({ type: 'draft', value })}
      onSave={() => dispatch({ type: 'save' })}
      saving={page.saving}
      status={status}
      error={error}
      onRetry={
        page.loadError
          ? () => dispatch({ type: 'load' })
          : page.saveError
            ? () => dispatch({ type: 'retry-save' })
            : undefined
      }
      showEmpty={!page.loadError}
      onSettings={() => dispatch({ type: 'open', screen: 'settings' })}
      suggestTitle={suggestTitle}
    />
  );
}

/** A page's screen: the app's four screens, wired to the store. */
export function NotesApp({ page, controls, dispatch, locales, live = true }: NotesAppProps) {
  const t = useT();
  useTimers(page, dispatch, live);
  if (page.screen === 'first-note')
    return (
      <FirstNoteView
        name={page.session.name}
        onWrite={() => dispatch({ type: 'open', screen: 'notes' })}
        onLater={() => dispatch({ type: 'open', screen: 'notes' })}
      />
    );
  if (page.screen === 'sign-in')
    return (
      <SignInView
        step="password"
        email={page.signIn.email}
        password={page.signIn.password}
        code=""
        onEmail={(value) => dispatch({ type: 'email', value })}
        onPassword={(value) => dispatch({ type: 'password', value })}
        onCode={() => {}}
        onSubmit={() => dispatch({ type: 'sign-in' })}
        onResend={() => {}}
        onBack={() => {}}
        busy={page.signIn.busy}
        error={page.signIn.error ? t('playground.signin.wrong') : undefined}
      />
    );
  if (page.screen === 'settings')
    return (
      <SettingsView
        languages={locales.map((code) => ({ id: code, label: languageName(code, code) }))}
        locale={controls.look.locale}
        onLocale={(next) => controls.setLook({ locale: next })}
        mode={controls.look.mode}
        onMode={(mode) => controls.setLook({ mode })}
        email={page.session.email}
        onSignOut={() => dispatch({ type: 'signed-out' })}
        onBack={() => dispatch({ type: 'open', screen: 'notes' })}
      />
    );
  return <NotesScreen page={page} dispatch={dispatch} />;
}

/** One named state as a scene: the app's real screen, with no timers. The scene names the sample
 * content it shows, so the snapshot treats it as data and not as untranslated interface text. */
export function NotesScene({
  state,
  notes,
  tip,
  draft,
}: {
  state: NotesState;
  notes?: readonly NotesPage['notes'][number][];
  tip?: string;
  draft?: string;
}) {
  const { locale } = useLocale();
  const quiet = () => {};
  const page = {
    ...seedFor(state),
    ...(notes === undefined ? {} : { notes }),
    ...(tip === undefined ? {} : { tip }),
    ...(draft === undefined ? {} : { draft }),
  };
  return (
    <NotesApp
      page={page}
      controls={{ look: { mode: 'light', locale, scale: 1 }, setLook: quiet }}
      dispatch={quiet}
      locales={['en', 'es']}
      live={false}
    />
  );
}
