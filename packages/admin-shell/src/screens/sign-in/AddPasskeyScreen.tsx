// "Add a passkey to continue": the container the session gate shows, and nothing else, while
// passkeys are required and this sign-in has none (`Me.operator.passkeyNeeded`).
import type { Client } from '@buffcore/sdk';
import type { ProductInfo } from '../../admin-context.ts';
import type { Environment } from '../../components/EnvBadge.tsx';
import { AddPasskeyView } from './AddPasskeyView.tsx';
import { addPasskey, usePasskeyPrompt } from './passkey-prompt.ts';

export interface AddPasskeyScreenProps {
  api: Client;
  product: ProductInfo;
  environment: Environment;
  /** The passkey is added: read who is signed in again, and the console opens. */
  onDone: () => Promise<unknown>;
  onSignOut: () => void;
}

export function AddPasskeyScreen({
  api,
  product,
  environment,
  onDone,
  onSignOut,
}: AddPasskeyScreenProps) {
  const prompt = usePasskeyPrompt();
  return (
    <AddPasskeyView
      product={product.name}
      env={environment}
      state={prompt.state}
      onAdd={(name) =>
        void prompt.run((signal) => addPasskey(api, name, signal)).then((ok) => ok && onDone())
      }
      onCancel={prompt.cancel}
      onSignOut={onSignOut}
    />
  );
}
