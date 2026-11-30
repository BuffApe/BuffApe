// One service in Admin › Services, from the list route: its settings saved with PATCH (a secret
// only ever replaced, never shown), a test whose result becomes its status, and turning it on or
// off after asking. Who changed it last is named from the operators' list.
import { listOperators } from '@buffcore/contracts/identity';
import {
  listServices,
  setServiceFields,
  testService,
  turnServiceOff,
  turnServiceOn,
} from '@buffcore/contracts/services';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { type ReactNode, useState } from 'react';
import { useAdmin } from '../../../admin-context.ts';
import { Banner } from '../../../components/Banner.tsx';
import { useConfirm } from '../../../components/ConfirmDialog.tsx';
import { Page } from '../../../components/Page.tsx';
import { EmptyState, ErrorState, Loading, useDescribeError } from '../../../components/states.tsx';
import { BackButton } from '../../content/labels.tsx';
import { useServiceConfirms } from './confirms.ts';
import { ServiceView } from './ServiceView.tsx';
import { takenBy } from './types.ts';
import { useServiceForm } from './useServiceForm.ts';

interface Props {
  serviceKey: string;
  onBack: () => void;
}

/** The writes, each reading the list again once it is done. */
function useWrites() {
  const { api } = useAdmin();
  const again = [listServices.path];
  return {
    save: useAction(api, setServiceFields, again),
    test: useAction(api, testService, again),
    on: useAction(api, turnServiceOn, again),
    off: useAction(api, turnServiceOff, again),
  };
}

/** The page before its service is read: loading, the error, or no such service. */
function Waiting({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <Page
      audit={false}
      title={t('admin.rail.services')}
      actions={<BackButton label={t('admin.services.back')} onBack={onBack} />}
    >
      {children}
    </Page>
  );
}

export function ServiceScreen({ serviceKey, onBack }: Props) {
  const t = useT();
  const { api } = useAdmin();
  const describe = useDescribeError();
  const list = useRoute(api, listServices, {});
  const operators = useRoute(api, listOperators, {});
  const writes = useWrites();
  const words = useServiceConfirms();
  const confirm = useConfirm(describe);
  const service = list.data?.items.find((s) => s.key === serviceKey);
  const form = useServiceForm(service);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  // Wait for the operators too, so "Last change" never names the wrong person while they load.
  if (!list.data || operators.isPending)
    return (
      <Waiting onBack={onBack}>
        {list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <Loading />
        )}
      </Waiting>
    );
  if (!service)
    return (
      <Waiting onBack={onBack}>
        <EmptyState icon="power" title={t('admin.services.notFound')} />
      </Waiting>
    );
  const names = Object.fromEntries(
    (operators.data?.items ?? []).map((o) => [o.userId, o.name || o.email]),
  );
  const params = { params: { service: service.key } };
  /** Run a write that doesn't ask first; say what happened. */
  const write = async (run: () => Promise<unknown>, done?: string) => {
    setSaid(null);
    try {
      await run();
      if (done) setSaid({ ok: true, text: done });
    } catch (e) {
      setSaid({ ok: false, text: describe(e) });
    }
  };
  // Google is offered only beside Apple: its page says to turn Apple on first while it is off. Email
  // sends through one service at a time: its page says to turn the one that's on off first.
  const needed = list.data.items.find((s) => s.key === service.needs);
  const taken = takenBy(service, list.data.items);
  const alone = !list.data.items.some(
    (s) => s.channel === service.channel && s.on && s.key !== service.key,
  );

  return (
    <ServiceView
      service={service}
      names={names}
      {...form.props}
      testing={writes.test.isPending}
      saving={writes.save.isPending}
      onSave={() =>
        void write(async () => {
          await writes.save.mutateAsync({ ...params, body: { fields: form.edits } });
          form.reset();
        }, t('admin.services.saved'))
      }
      onTest={() => void write(() => writes.test.mutateAsync(params))}
      onOn={() => confirm.ask({ ...words.on(service), run: () => writes.on.mutateAsync(params) })}
      onOff={() =>
        confirm.ask({
          ...words.off(service, { alone, production: list.data?.noneOn === 'failed' }),
          run: () => writes.off.mutateAsync(params),
        })
      }
      onBack={onBack}
      {...(needed && !needed.on ? { needsFirst: needed.label } : {})}
      {...(taken ? { takenBy: taken.label } : {})}
      notice={
        <>
          {confirm.notice}
          {said && (
            <Banner tone={said.ok ? 'success' : 'error'} onDismiss={() => setSaid(null)}>
              {said.text}
            </Banner>
          )}
        </>
      }
      overlay={confirm.dialog}
    />
  );
}
