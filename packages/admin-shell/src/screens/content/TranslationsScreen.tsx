// Content › Translations, read from the coverage route: each language's counts, and one
// language's gaps (`?language=es`). A missing string shows its English text when the console has
// its catalog, else only its key; a content gap opens its item in Content › Items.
import { readTranslationCoverage } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useSearchParams } from '../../router.ts';
import { useOpen } from '../people/navigate.ts';
import { useKindName } from './labels.tsx';
import { ITEMS_PATH, useKinds } from './navigate.ts';
import { LanguageGapsView, TranslationsView } from './TranslationsView.tsx';
import { coverageRows, languageGaps } from './translations-map.ts';

/** Loading or a failed read, shown in place of the page's lists. */
function readState(read: { isPending: boolean; error: unknown; refetch: () => unknown }) {
  if (read.isPending) return <Loading />;
  if (read.error) return <ErrorState error={read.error} onRetry={() => void read.refetch()} />;
  return undefined;
}

function LanguageScreen({ locale, onBack }: { locale: string; onBack: () => void }) {
  const { api } = useAdmin();
  const t = useT();
  const kind = useKindName(useKinds());
  const go = useOpen();
  const read = useRoute(api, readTranslationCoverage, { query: { locale, limit: 1000 } });
  const language = read.data?.languages[0];
  const state = readState(read);
  // Until it is read (or if it can't be), the list's page says so.
  if (state || !language) return <TranslationsView languages={[]} onOpen={onBack} state={state} />;
  const english = (key: string) => {
    const text = t(key, { lng: read.data?.source ?? 'en' });
    return text === key ? null : text;
  };
  return (
    <LanguageGapsView
      {...languageGaps(language, { english, kind })}
      onBack={onBack}
      onOpenItem={(item) => go(ITEMS_PATH, { item })}
    />
  );
}

export function TranslationsScreen() {
  const { api } = useAdmin();
  const [search, setSearch] = useSearchParams();
  // Counts only; not read while one language is open.
  const read = useRoute(
    api,
    readTranslationCoverage,
    { query: { limit: 0 } },
    { enabled: !search.language },
  );
  if (search.language) {
    return <LanguageScreen locale={search.language} onBack={() => setSearch({})} />;
  }
  const state = readState(read);
  return (
    <TranslationsView
      languages={read.data ? coverageRows(read.data) : []}
      onOpen={(language) => setSearch({ language })}
      {...(state ? { state } : {})}
    />
  );
}
