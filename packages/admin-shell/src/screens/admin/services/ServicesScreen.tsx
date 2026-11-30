// Admin › Services (Owner only), read from the services routes: every service by channel with its
// status, and one service's page. The address keeps the open service (`?service=<key>`), so a link
// opens it.
import { listServices } from '@buffcore/contracts/services';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../../admin-context.ts';
import { ErrorState, Loading } from '../../../components/states.tsx';
import { useSearchParams } from '../../../router.ts';
import { ServiceScreen } from './ServiceScreen.tsx';
import { ServicesView } from './ServicesView.tsx';

function ServicesList({ onOpen }: { onOpen: (service: string) => void }) {
  const { api } = useAdmin();
  const list = useRoute(api, listServices, {});
  return (
    <ServicesView
      services={list.data?.items ?? []}
      production={list.data?.noneOn === 'failed'}
      onOpen={(row) => onOpen(row.key)}
      state={
        list.data ? undefined : list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <Loading />
        )
      }
    />
  );
}

export function ServicesScreen() {
  const [search, setSearch] = useSearchParams();
  if (search.service)
    return (
      <ServiceScreen
        key={search.service}
        serviceKey={search.service}
        onBack={() => setSearch({})}
      />
    );
  return <ServicesList onOpen={(service) => setSearch({ service })} />;
}
