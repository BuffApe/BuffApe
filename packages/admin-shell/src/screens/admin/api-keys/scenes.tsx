// Admin › API keys and the OAuth consent page for prototype scenes (v0.6, version P2): the lists,
// a new key's or client's sheet, asking before a key is made or revoked, and a secret shown once.
// Development only: exported through `@buffcore/admin-shell/prototype`.
import { ConfirmDialog } from '../../../components/ConfirmDialog.tsx';
import type { ConfirmWords } from '../../content/confirms.ts';
import { ApiKeysView, type ApiKeysViewProps } from './ApiKeysView.tsx';
import { useKeyConfirms } from './confirms.ts';
import { type ClientDraft, type KeyDraft, NewKeySheet, RegisterClientSheet } from './KeySheets.tsx';

export { OAuthConsentView, type OAuthConsentViewProps } from '../../sign-in/OAuthConsentView.tsx';
export type { ClientDraft, KeyDraft } from './KeySheets.tsx';
export type * from './types.ts';
export { ApiKeysView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

type Page = Omit<
  ApiKeysViewProps,
  'onTab' | 'onNew' | 'onRevokeKey' | 'onRevokeClient' | 'onDismissCreated' | 'overlay'
>;

export interface ApiKeysSceneProps extends Page {
  /** A sheet open with its draft: a new key of a kind, or registering a client. */
  sheet?: { kind: 'api' | 'gateway'; draft: KeyDraft } | { kind: 'clients'; draft: ClientDraft };
  /** The roles the Owner holds, for a new API key. */
  roles?: readonly string[];
  /** Ask before the sheet's draft is made, or before the key or client with this ID is revoked. */
  asking?: 'create' | { revoke: string };
  /** With `user-door` on: the client sheet asks whom it acts for. */
  audiences?: boolean;
}

function Asking({ words }: { words: ConfirmWords }) {
  return (
    <ConfirmDialog
      title={words.title}
      changes={words.changes}
      ok={words.ok}
      {...(words.undo ? { undo: words.undo } : {})}
      {...(words.danger ? { danger: true } : {})}
      onOk={noop}
      onCancel={noop}
    />
  );
}

function useOverlay({ sheet, roles = [], asking, keys, clients, audiences }: ApiKeysSceneProps) {
  const confirms = useKeyConfirms();
  if (asking === 'create' && sheet) {
    return (
      <Asking
        words={
          sheet.kind === 'clients'
            ? confirms.register(sheet.draft)
            : confirms.create(sheet.kind, sheet.draft)
        }
      />
    );
  }
  if (asking && asking !== 'create') {
    const key = keys?.find((k) => k.id === asking.revoke);
    const client = clients?.find((c) => c.id === asking.revoke);
    if (key) return <Asking words={confirms.revokeKey(key)} />;
    if (client) return <Asking words={confirms.revokeClient(client)} />;
  }
  if (sheet?.kind === 'clients') {
    return (
      <RegisterClientSheet
        draft={sheet.draft}
        onDraft={noop}
        onContinue={noop}
        onClose={noop}
        audiences={audiences ?? false}
      />
    );
  }
  if (sheet) {
    return (
      <NewKeySheet
        kind={sheet.kind}
        draft={sheet.draft}
        roles={roles}
        onDraft={noop}
        onContinue={noop}
        onClose={noop}
      />
    );
  }
  return null;
}

/** Admin › API keys, with a sheet, a question or a secret shown once as the props say. */
export function ApiKeysScene(props: ApiKeysSceneProps) {
  const { sheet: _sheet, roles: _roles, asking: _asking, audiences: _audiences, ...page } = props;
  const overlay = useOverlay(props);
  return (
    <ApiKeysView
      {...page}
      onTab={noop}
      onNew={noop}
      onRevokeKey={noop}
      onRevokeClient={noop}
      onDismissCreated={noop}
      overlay={overlay}
    />
  );
}
