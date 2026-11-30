import { getMe } from '@buffcore/contracts/identity';
import { matchLocale } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { type ReactNode, useContext, useEffect, useRef } from 'react';
import { AccountScope } from './account/scope.tsx';
import { MeContext, useShell } from './context.ts';
import { DeviceModes } from './devices/Modes.tsx';
import { DeviceModeContext } from './devices/mode.ts';
import { Unset } from './devices/Unset.tsx';
import { type Fonts, useShellFonts } from './fonts.ts';
import { isSignedOut } from './messages.ts';
import { PreviewBanner } from './preview.tsx';
import { SignIn } from './SignIn.tsx';
import { Loading, Offline, PreviewEnded, Staff } from './states.tsx';

/**
 * Shows the loading state until the fonts are ready. With `devices`, the device's mode decides
 * next (profile mode, or the member's way in, where nobody signed in sees welcome); without it,
 * the member's way in, where nobody signed in sees sign-in.
 */
export function Gate({
  fonts,
  onFontError,
  open,
  consoleUrl,
  children,
}: {
  fonts: Fonts | undefined;
  onFontError: (error: Error) => void;
  open: boolean | undefined;
  consoleUrl: string | undefined;
  children: ReactNode;
}) {
  const ready = useShellFonts(fonts, onFontError);
  const devices = useContext(DeviceModeContext);
  if (open) return ready ? children : <Loading />;
  if (!devices) {
    return (
      <Member ready={ready} signedOut={<SignIn withSignUp />} consoleUrl={consoleUrl}>
        {children}
      </Member>
    );
  }
  return (
    <DeviceModes ready={ready} app={children}>
      <Member ready={ready} signedOut={<Unset />} consoleUrl={consoleUrl}>
        {children}
      </Member>
    </DeviceModes>
  );
}

/**
 * Shows the loading state until the fonts are `ready` and we know who is here; then `signedOut`
 * until someone is signed in; then the app, in that person's language. A preview skips sign-in
 * and shows its banner above the app. Staff signed in with no member account (the console's
 * sign-in, on the web) see that they are signed in as staff, never the member screens.
 */
function Member(props: {
  ready: boolean;
  signedOut: ReactNode;
  consoleUrl: string | undefined;
  children: ReactNode;
}) {
  const { ready, signedOut, consoleUrl, children } = props;
  const { api, productLocales, preview } = useShell();
  const me = useRoute(api, getMe, {});
  const { locale, setLocale } = useLocale();
  const applied = useRef<string | undefined>(undefined);
  const userId = me.data?.user.id;
  const saved = me.data?.user.locale;

  // At sign-in, switch to the language saved on the person.
  useEffect(() => {
    if (!userId || applied.current === userId) return;
    applied.current = userId;
    if (saved) {
      const next = matchLocale(saved, productLocales);
      if (next !== locale) void setLocale(next);
    }
  }, [userId, saved, productLocales, locale, setLocale]);

  // Asking `me` again (the tab coming back into view) reads as pending while nobody is signed in,
  // since there's no data: keep sign-in on screen meanwhile, or its step and fields are lost.
  const signedOutBefore = useRef(false);
  if (me.data) signedOutBefore.current = false;
  else if (me.error && isSignedOut(me.error)) signedOutBefore.current = true;

  if (!ready) return <Loading />;
  if (me.isPending) return signedOutBefore.current && !preview ? signedOut : <Loading />;
  if (me.error) {
    if (!isSignedOut(me.error)) return <Offline onRetry={() => void me.refetch()} />;
    // A preview never signs in: its token has ended.
    return preview ? <PreviewEnded /> : signedOut;
  }
  if (!preview && me.data.operator && me.data.accounts.length === 0)
    return <Staff email={me.data.user.email} consoleUrl={consoleUrl} />;
  const app = (
    <MeContext.Provider value={me.data}>
      <AccountScope
        key={me.data.user.id}
        refreshMe={async () => {
          const read = await me.refetch();
          return read.isSuccess ? read.data.accounts : undefined;
        }}
      >
        {children}
      </AccountScope>
    </MeContext.Provider>
  );
  return preview ? <PreviewBanner>{app}</PreviewBanner> : app;
}
