import { errorText, Loading, useShell } from '@buffcore/app-shell';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';
import { getStatus, joinWaitlist, leaveWaitlist } from '../contract.ts';
import { WaitlistLaunchView } from './WaitlistLaunchView.tsx';
import { WaitlistStatusView } from './WaitlistStatusView.tsx';

export interface WaitlistScreenProps {
  productName: string;
}

const one = (value: string | string[] | undefined) =>
  typeof value === 'string' && value ? value : undefined;

/**
 * The public waitlist page, wired: the launch page (`?ref=` a friend's code, `?src=` the source),
 * or, from the emailed link (`?status=`), the person's place. The product shows it inside
 * `<AppShell open>`, since nobody signs in to join.
 */
export function WaitlistScreen({ productName }: WaitlistScreenProps) {
  const params = useLocalSearchParams<{ status?: string; ref?: string; src?: string }>();
  const token = one(params.status);
  if (token) return <Status productName={productName} token={token} />;
  const ref = one(params.ref);
  const src = one(params.src);
  return (
    <Launch productName={productName} {...(ref ? { code: ref } : {})} {...(src ? { src } : {})} />
  );
}

interface LaunchProps {
  productName: string;
  /** A friend's referral code (`?ref=`). */
  code?: string;
  src?: string;
  /** The emailed link didn't open: the person left the list, or the link is broken. */
  linkError?: string;
}

function Launch(props: LaunchProps) {
  const t = useT();
  const { api } = useShell();
  const join = useAction(api, joinWaitlist, []);
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const body = {
    email: email.trim(),
    website,
    ...(props.code ? { ref: props.code } : {}),
    ...(props.src ? { src: props.src } : {}),
  };
  const error = join.error ? errorText(join.error, t) : props.linkError;
  return (
    <WaitlistLaunchView
      productName={props.productName}
      email={email}
      onEmail={setEmail}
      onJoin={() => join.mutate({ body })}
      joining={join.isPending}
      joined={join.isSuccess}
      referred={Boolean(props.code)}
      {...(error ? { error } : {})}
      website={website}
      onWebsite={setWebsite}
    />
  );
}

/** Copy on the web; a phone's share sheet elsewhere (React Native has no clipboard of its own). */
async function copy(link: string) {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard) await clipboard.writeText(link);
  else await Share.share({ message: link });
}

function Status(props: { productName: string; token: string }) {
  const t = useT();
  const { api } = useShell();
  const leave = useAction(api, leaveWaitlist, []);
  // Opening it confirms the address. Once they left, the entry is gone: it is not read again.
  const status = useRoute(
    api,
    getStatus,
    { params: { token: props.token } },
    { enabled: !leave.isSuccess },
  );
  const [copied, setCopied] = useState(false);
  const data = status.data;
  if (!data) {
    if (!status.error) return <Loading />;
    return <Launch productName={props.productName} linkError={errorText(status.error, t)} />;
  }
  return (
    <WaitlistStatusView
      productName={props.productName}
      place={data.place}
      waiting={data.waiting}
      referrals={data.referrals}
      referralLink={data.referralLink}
      invited={data.invited}
      onCopy={() => void copy(data.referralLink).then(() => setCopied(true))}
      copied={copied}
      onLeave={() => leave.mutate({ params: { token: props.token } })}
      leaving={leave.isPending}
      left={leave.isSuccess}
      {...(leave.error ? { error: errorText(leave.error, t) } : {})}
    />
  );
}
