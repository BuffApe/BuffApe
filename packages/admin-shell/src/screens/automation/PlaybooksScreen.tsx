// Automation › Playbooks, read from S3's routes: the product's playbooks listed, and one read in
// full (`?playbook=support`). The Markdown shows as text, never as HTML.
import { listPlaybooks, readPlaybook } from '@buffcore/contracts/automation';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useSearchParams } from '../../router.ts';
import { PlaybooksView, PlaybookView } from './PlaybooksView.tsx';

/** Loading or a failed read, shown in place of the list. */
function readState(read: { isPending: boolean; error: unknown; refetch: () => unknown }) {
  if (read.isPending) return <Loading />;
  if (read.error) return <ErrorState error={read.error} onRetry={() => void read.refetch()} />;
  return undefined;
}

function PlaybookScreen({ area, onBack }: { area: string; onBack: () => void }) {
  const { api } = useAdmin();
  const read = useRoute(api, readPlaybook, { params: { area } });
  const state = readState(read);
  if (state || !read.data) return <PlaybooksView playbooks={[]} onOpen={onBack} state={state} />;
  const { area: key, title, body } = read.data;
  return <PlaybookView playbook={{ key, title, body }} onBack={onBack} />;
}

export function PlaybooksScreen() {
  const { api } = useAdmin();
  const [search, setSearch] = useSearchParams();
  const read = useRoute(api, listPlaybooks, {}, { enabled: !search.playbook });
  if (search.playbook) {
    return <PlaybookScreen area={search.playbook} onBack={() => setSearch({})} />;
  }
  const state = readState(read);
  return (
    <PlaybooksView
      playbooks={(read.data?.items ?? []).map((p) => ({ key: p.area, title: p.title }))}
      onOpen={(p) => setSearch({ playbook: p.key })}
      {...(state ? { state } : {})}
    />
  );
}
