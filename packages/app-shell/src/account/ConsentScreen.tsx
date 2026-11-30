import { giveConsent, listConsentKinds, readLegalText } from '@buffcore/contracts/consent';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { type ReactNode, useState } from 'react';
import { useShell } from '../context.ts';
import { Loading, Offline } from '../states.tsx';
import { ConsentView, type ConsentViewProps } from './ConsentView.tsx';
import { codeOf, useAccountId, useProfileNames } from './wiring.ts';

/** BuffCore's verification method in development and tests (refused in production). */
const TEST_METHOD = 'test';

export interface ConsentScreenProps {
  /** The product's consent kind, e.g. `parental`. */
  kind: string;
  /** The profile it is about, when the kind is about one. */
  profileId?: string;
  /**
   * The product's verification method, its words or component in `verification`, and `proof`,
   * what the method checks. Without one, development uses BuffCore's test method.
   */
  method?: string;
  verification?: ReactNode;
  proof?: () => unknown;
  /** Given, or already in force. */
  onDone: () => void;
  onBack: () => void;
}

/** The refusals the view words itself; anything else is "try again". */
const ERRORS: Record<string, ConsentViewProps['error']> = {
  consent_not_verified: 'notVerified',
  consent_text_changed: 'changed',
};

/**
 * Consent, wired: the kind's legal text in the reader's language (or another that has it), and
 * "I agree" records it with the version and the language read.
 */
export function ConsentScreen(props: ConsentScreenProps) {
  const { kind: key, profileId, method, verification, proof, onDone, onBack } = props;
  const { api, dev } = useShell();
  const accountId = useAccountId();
  const names = useProfileNames(accountId);
  const [locale, setLocale] = useState<string>();
  const kinds = useRoute(api, listConsentKinds, {});
  const kind = kinds.data?.kinds.find((k) => k.key === key);
  const text = useRoute(
    api,
    readLegalText,
    { params: { key: kind?.text ?? '' }, query: locale ? { locale } : {} },
    { enabled: Boolean(kind) },
  );
  const give = useAction(api, giveConsent);

  const failed = kinds.error ?? text.error;
  if (failed)
    return <Offline onRetry={() => void Promise.all([kinds.refetch(), text.refetch()])} />;
  if (kinds.data && !kind) throw new Error(`The product has no consent kind "${key}"`);
  if (!text.data || !accountId) return <Loading />;

  const testMethod = !method && dev && Boolean(kind?.methods.includes(TEST_METHOD));
  const code = codeOf(give.error);
  const error = give.isError ? (code && ERRORS[code]) || 'failed' : undefined;
  const about = profileId ? names.get(profileId) : undefined;
  const agree = () => {
    const read = text.data;
    give.mutate(
      {
        params: { accountId },
        body: {
          kind: key,
          ...(profileId ? { profileId } : {}),
          method: method ?? TEST_METHOD,
          text: { locale: read.locale, versionNo: read.versionNo },
          ...(proof ? { proof: proof() } : {}),
        },
      },
      {
        onSuccess: onDone,
        onError: (e) => {
          // Already in force: nothing to give. A newer text: show it, to be read first.
          if (codeOf(e) === 'consent_given') {
            give.reset();
            onDone();
          }
          if (codeOf(e) === 'consent_text_changed') void text.refetch();
        },
      },
    );
  };
  return (
    <ConsentView
      text={text.data}
      onLocale={(next) => {
        give.reset();
        setLocale(next);
      }}
      {...(about ? { about } : {})}
      {...(verification ? { verification } : {})}
      testMethod={testMethod}
      onAgree={agree}
      onBack={onBack}
      busy={give.isPending}
      {...(error ? { error } : {})}
    />
  );
}
