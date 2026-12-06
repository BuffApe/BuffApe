import { errorText, Loading, useMe, useShell } from '@buffcore/app-shell';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { type Billing, checkEvents, getBilling, openPortal, startCheckout } from '../contract.ts';
import { BillingView } from './BillingView.tsx';

/** How long the page waits for Stripe's report after Checkout: 30 reads, 2 seconds apart. */
const WAIT_MS = 2000;
const WAIT_READS = 30;

/** Shown with a read that failed: its error, and nothing that would mislead. */
const NOTHING: Billing = {
  mode: 'live',
  plans: [],
  subscription: null,
  failed: null,
  paid: [],
  usage: [],
};

/** Stripe's page: in this tab on the web, so Checkout and the portal come back to `/payments`. */
function openStripe(url: string) {
  if (Platform.OS === 'web') globalThis.open(url, '_self');
  else void Linking.openURL(url);
}

/** Whether Stripe's report of the plan just paid has arrived. */
const arrived = (billing: Billing | undefined, plan: string) =>
  Boolean(
    billing &&
      ((billing.subscription?.plan === plan && billing.subscription.status !== 'canceled') ||
        billing.paid.includes(plan)),
  );

/**
 * "Plan and billing", wired, for the account's Owner (or a role given the rights): the product's
 * route is one line, `export { BillingScreen as default } from '@buffcore/payments/app';`, at
 * `/payments`, where Checkout and the portal come back. Back from Checkout (`?paid=<plan>`), it
 * asks the worker to read Stripe's events now and waits until the plan shows.
 */
export function BillingScreen({ returnTo }: { returnTo?: string } = {}) {
  const t = useT();
  const { api } = useShell();
  const me = useMe();
  const accountId = (me.accounts.find((a) => a.isPrimary) ?? me.accounts[0])?.id ?? '';
  const { paid } = useLocalSearchParams<{ paid?: string }>();
  const waitingFor = typeof paid === 'string' && paid ? paid : undefined;
  const billing = useRoute(
    api,
    getBilling,
    { params: { accountId } },
    {
      enabled: Boolean(accountId),
      refetchInterval: (query) =>
        waitingFor &&
        !arrived(query.state.data, waitingFor) &&
        query.state.dataUpdateCount < WAIT_READS
          ? WAIT_MS
          : false,
    },
  );
  const check = useAction(api, checkEvents, []);
  const checkout = useAction(api, startCheckout, []);
  const portal = useAction(api, openPortal, []);
  const [selected, setSelected] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const [waiting, setWaiting] = useState(false);
  const [reads, setReads] = useState(0);
  const { mutate: checkNow } = check;
  useEffect(() => {
    if (waitingFor) checkNow({});
  }, [waitingFor, checkNow]);
  useEffect(() => {
    if (billing.dataUpdatedAt) setReads((n) => n + 1);
  }, [billing.dataUpdatedAt]);

  const open = (which: string, call: Promise<{ url: string }>) => {
    setOpening(which);
    setWaiting(false);
    call
      .then(({ url }) => {
        if (typeof url === 'string') openStripe(url);
        else {
          // A product rule can hold the checkout and return 202 instead of a URL.
          setOpening(undefined);
          setWaiting(true);
        }
      })
      .catch(() => setOpening(undefined));
  };
  const data = billing.data;
  if (!data && !billing.error) return <Loading />;
  const failure = billing.error ?? checkout.error ?? portal.error;
  const message = failure ? errorText(failure, t) : waiting ? t('payments.app.waiting') : undefined;
  const confirming = waitingFor !== undefined && !arrived(data, waitingFor) && reads < WAIT_READS;
  return (
    <BillingView
      billing={data ?? NOTHING}
      {...(selected ? { selected } : {})}
      onSelect={setSelected}
      onCheckout={(plan) =>
        open(plan, checkout.mutateAsync({ params: { accountId }, body: { plan, returnTo } }))
      }
      onManage={() => open('portal', portal.mutateAsync({ params: { accountId } }))}
      {...(opening ? { opening } : {})}
      confirming={confirming}
      {...(message ? { error: message } : {})}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
