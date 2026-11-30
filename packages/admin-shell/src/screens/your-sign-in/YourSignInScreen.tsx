// "Your sign-in", reached from the operator menu: the container reads the operator's own sign-in,
// adds a passkey with the browser's prompt, and asks before removing one.
import { getMe, getYourSignIn, removeYourPasskey } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { canOfferPasskey } from '../sign-in/passkey-host.ts';
import { addPasskey, usePasskeyPrompt } from '../sign-in/passkey-prompt.ts';
import { AddPasskeySheet } from './AddPasskeySheet.tsx';
import { useRemovePasskeyWords } from './confirms.ts';
import type { Passkey } from './types.ts';
import { YourSignInView } from './YourSignInView.tsx';

/** Where the page is, outside the rail. */
export const YOUR_SIGN_IN_PATH = '/your-sign-in';

export function YourSignInScreen() {
  const t = useT();
  const { api, product } = useAdmin();
  const queryClient = useQueryClient();
  const read = useRoute(api, getYourSignIn, {});
  const remove = useAction(api, removeYourPasskey, [getYourSignIn.path]);
  const confirm = useConfirm(useDescribeError());
  const words = useRemovePasskeyWords();
  const prompt = usePasskeyPrompt();
  /** The name typed while the add sheet is open. */
  const [adding, setAdding] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>();

  if (read.isPending || read.error) {
    return (
      <Page title={t('admin.you.title')} audit={false}>
        {read.error ? (
          <ErrorState error={read.error} onRetry={() => void read.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  }
  const { policy, twoFactor, passkeys } = read.data;

  const add = async (name: string) => {
    if (!(await prompt.run((signal) => addPasskey(api, name, signal)))) return;
    setAdding(null);
    setNotice(t('admin.you.add.done', { name }));
    await read.refetch();
  };
  const close = () => {
    prompt.cancel();
    setAdding(null);
  };
  const askRemove = (passkey: Passkey) => {
    const { done, ...asked } = words(passkey, passkeys.length - 1, policy, product.name);
    setNotice(undefined);
    confirm.ask({
      ...asked,
      run: async () => {
        await remove.mutateAsync({ params: { passkeyId: passkey.id } });
        setNotice(done);
      },
    });
  };
  const overlay =
    adding === null ? (
      confirm.dialog
    ) : (
      <AddPasskeySheet
        name={adding}
        onName={setAdding}
        state={prompt.state}
        onAdd={() => void add(adding.trim())}
        onCancelWait={prompt.cancel}
        onClose={close}
      />
    );
  return (
    <YourSignInView
      product={product.name}
      policy={policy}
      twoFactor={twoFactor}
      passkeys={passkeys}
      canAdd={canOfferPasskey(policy)}
      onAdd={() => {
        setNotice(undefined);
        setAdding('');
      }}
      onRemove={askRemove}
      // Two-step setup is the session gate's: reading who is signed in again opens it.
      onSetUpTwoStep={() => void queryClient.invalidateQueries({ queryKey: ['GET', getMe.path] })}
      overlay={overlay}
      {...(notice ? { notice } : {})}
    />
  );
}
