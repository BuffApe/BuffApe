import { useLocale } from '@buffcore/i18n/react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { HomeSource } from '../../app/prototype-home.ts';
import { pageMode } from '../frame/layout.ts';
import { PrototypeAppView } from './PrototypeAppView.tsx';
import { PrototypeAttempt } from './PrototypeAttempt.tsx';
import { PrototypePreview } from './PrototypePreview.tsx';
import { type AppStatus, PrototypeUnavailable } from './PrototypeUnavailable.tsx';
import {
  type PlayableJourney,
  prototypeAddress,
  prototypeNavigationId,
} from './prototype-bridge.ts';
import { framedAddress } from './prototype-site.ts';
import type { DataState, ProtoView } from './protoView.ts';
import type { JourneyRole } from './types.ts';

export interface PrototypeAppProps {
  url?: string;
  running?: boolean;
  /** Whether Take is offered: the app answered lately, so one missed probe does not flip it. */
  snapshotReady?: boolean;
  frameBlocked?: boolean;
  source: HomeSource;
  previewIdentity?: string;
  product: string;
  onDev?: () => void;
  /** A journey Play asked for on another page: selected at its first step once the app lists it. */
  play?: PlayRequest;
  /** The request was taken (or another choice was made), so it is not played again. */
  onPlayed?: () => void;
}
/** A planned journey: the app's journey with this key, or else with this title, is played. */
export type PlayRequest = { id: string; name?: string };
export type Props = PrototypeAppProps & {
  reviewPanel?: (ready: boolean, snapshotOk: boolean) => ReactNode;
  preview?: {
    roles: readonly JourneyRole[];
    device?: ProtoView['device'];
    onDevice?: (device: NonNullable<ProtoView['device']>) => void;
  };
};

export function PrototypeApp(props: Props) {
  const { locale } = useLocale();
  const mode = pageMode() ?? 'light';
  const address = prototypeAddress(props.url);
  const local = !!address && ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname);
  const href = address && new URL(address);
  if (href) href.search = new URLSearchParams({ locale, mode }).toString();
  // Every check runs on the address as given and on the one that will be framed.
  const framed = address && framedAddress(address);
  const blocked =
    !address ||
    !framed ||
    [address, framed].some(
      (checked) =>
        checked.host === location.host ||
        (location.protocol === 'https:' && checked.protocol === 'http:'),
    );
  const selection = useContext(PreviewChoiceContext);
  const previewIdentity =
    props.previewIdentity && JSON.stringify([props.previewIdentity, address?.href]);
  useEffect(() => {
    if (
      selection?.current &&
      previewIdentity &&
      (selection.current.identity !== previewIdentity || props.source === 'missing')
    ) {
      selection.current = undefined;
    }
  }, [previewIdentity, props.source, selection]);
  const identity = JSON.stringify([address?.href, locale, mode, previewIdentity]);
  const [attempt, setAttempt] = useState({ identity, started: false });
  // After the first answering probe, the frame's own heartbeat decides when it has stopped.
  const started = props.running === true || (attempt.identity === identity && attempt.started);
  if (attempt.identity !== identity || attempt.started !== started) {
    setAttempt({ identity, started });
  }
  const status = props.frameBlocked
    ? 'refused'
    : !started && props.running === false
      ? 'stopped'
      : props.source === 'missing'
        ? 'missing'
        : !started
          ? 'loading'
          : blocked
            ? 'blocked'
            : undefined;
  if (status || !address || !framed)
    return (
      <UnavailablePreview
        {...props}
        status={status ?? 'blocked'}
        href={props.running && (status !== 'refused' || local) ? href?.href : undefined}
      />
    );
  return (
    <PlayableApp
      key={identity}
      {...props}
      previewIdentity={previewIdentity}
      address={framed.href}
      given={address.href}
      href={href?.href ?? address.href}
      locale={locale}
      mode={mode}
    />
  );
}

function UnavailablePreview({
  status,
  href,
  ...props
}: Props & { status: AppStatus; href?: string }) {
  const app = (
    <PrototypeUnavailable
      status={status}
      quiet={!!props.preview}
      product={props.product}
      onDev={props.onDev}
      href={href}
    />
  );
  if (props.preview)
    return (
      <PrototypePreview
        product={props.product}
        groups={[]}
        app={app}
        ready={false}
        device={props.preview.device ?? 'mobile'}
        onDevice={props.preview.onDevice}
      />
    );
  return (
    <PrototypeAppView
      title={props.product}
      ready={false}
      journeys={[]}
      onPlay={() => {}}
      app={app}
      reviewPanel={props.reviewPanel?.(
        false,
        !!(props.snapshotReady ?? props.running) && status !== 'missing',
      )}
    />
  );
}

export type LoadedProps = Props & {
  address: string;
  given: string;
  href: string;
  locale: string;
  mode: string;
};
export type Choice = {
  journey?: PlayableJourney;
  step?: number;
  data?: DataState;
  overlay?: boolean;
};
export type Navigation = Choice & { id: string };
export type SavedPreview = { identity: string; choice: Choice };
export const PreviewChoiceContext = createContext<{ current: SavedPreview | undefined } | null>(
  null,
);

function PlayableApp(props: LoadedProps) {
  const selection = useContext(PreviewChoiceContext);
  const identity = props.previewIdentity;
  const saved =
    identity && selection?.current?.identity === identity ? selection.current.choice : undefined;
  // After a source failure the default app can run without sending the saved choice.
  const [restore, setRestore] = useState(!!saved && props.source !== 'present');
  const initialNavigation = (): Navigation => ({
    ...(props.source === 'present' ? saved : undefined),
    id: prototypeNavigationId(),
  });
  const [navigation, setNavigation] = useState(() =>
    restore && props.source === 'loading' ? undefined : initialNavigation(),
  );
  if (restore && props.source === 'present') {
    setRestore(false);
    setNavigation(initialNavigation());
  } else if (!navigation && props.source === 'failed') {
    setNavigation(initialNavigation());
  }
  const [asGiven, setAsGiven] = useState(false);
  const useGivenAddress = useCallback(() => setAsGiven(true), []);
  const container = useRef<HTMLDivElement>(null);
  if (!navigation) return <UnavailablePreview {...props} status="loading" />;
  const navigate = (choice: Choice, shown: boolean) => {
    setRestore(false);
    props.onPlayed?.();
    if (identity && selection) selection.current = { identity, choice };
    // A choice the running app was told keeps the document (no reload); any other loads anew.
    setNavigation({ ...choice, id: shown ? navigation.id : prototypeNavigationId() });
  };
  return (
    <div ref={container} style={{ display: 'contents' }}>
      <PrototypeAttempt
        key={props.preview ? undefined : navigation.id}
        {...props}
        address={asGiven ? props.given : props.address}
        onSwitch={useGivenAddress}
        navigation={navigation}
        onNavigate={(choice, shown) => {
          navigate(choice, shown);
          if (!props.preview)
            container.current
              ?.querySelector('[data-section="app"]')
              ?.scrollIntoView({ block: 'start', behavior: 'instant' });
        }}
      />
    </div>
  );
}
