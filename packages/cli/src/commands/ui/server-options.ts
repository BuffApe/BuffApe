import { authorityT } from './approval-authority.ts';
import { saveHostT, saveTimeout } from './host-save.ts';
import { mergeT, mergeTimeout } from './merge-authority.ts';
import { checkedOutside } from './outside.ts';
import { checkedHostParts } from './page.ts';
import type { UiServerOptions } from './server.ts';
import { checkedTheme } from './theme-option.ts';

/** Validate host-owned registration before the server starts listening. */
export function checkedUiOptions(input: UiServerOptions): UiServerOptions {
  if (input.approval && !input.signIn) throw new Error(authorityT('ui.authority.signIn'));
  if (input.merge && !input.signIn) throw new Error(mergeT('ui.merge.signIn'));
  if (input.merge) mergeTimeout(input.mergeTimeoutMs);
  if (input.save && !input.signIn) throw new Error(saveHostT('ui.saveHost.signIn'));
  if (input.save) saveTimeout(input.saveTimeoutMs);
  const signedIn = Boolean(input.signIn);
  return {
    ...input,
    contained: input.contained === true,
    hostLaunched: input.hostLaunched === true,
    hostParts: checkedHostParts(input.hostParts, signedIn),
    outside: checkedOutside(input.outside, signedIn),
    theme: checkedTheme(input.theme),
  };
}
