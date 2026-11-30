// The sheet that makes a key or registers a client: it keeps the draft, and Continue asks first.
// Cancelling the question returns to the sheet with the draft as it was; a yes makes it.
import type { RouteInput } from '@buffcore/contracts';
import type { createApiKey, createMcpClient } from '@buffcore/contracts/connect';
import { useState } from 'react';
import { useAdmin } from '../../../admin-context.ts';
import type { ConfirmSpec } from '../../../components/ConfirmDialog.tsx';
import type { useKeyConfirms } from './confirms.ts';
import { type ClientDraft, type KeyDraft, NewKeySheet, RegisterClientSheet } from './KeySheets.tsx';
import type { KeysTab } from './types.ts';

type Open = { kind: 'api' | 'gateway'; draft: KeyDraft } | { kind: 'clients'; draft: ClientDraft };

/** What the routes are sent: one of them, by the sheet's kind. */
export type CreateInput =
  | { key: RouteInput<typeof createApiKey>['body'] }
  | { client: RouteInput<typeof createMcpClient>['body'] };

export interface KeySheetOptions {
  ask: (spec: ConfirmSpec) => void;
  /** Make it: the secret in the answer is the caller's to show once. */
  create: (input: CreateInput) => Promise<void>;
  words: ReturnType<typeof useKeyConfirms>;
}

const emptyKey: KeyDraft = { name: '', roles: [], days: '90' };

/** The draft as its route takes it. */
function keyBody(kind: 'api' | 'gateway', draft: KeyDraft) {
  const base = { name: draft.name.trim(), expiresInDays: Number(draft.days) };
  return kind === 'api' ? { kind, ...base, roles: [...draft.roles] } : { kind, ...base };
}

const clientBody = (draft: ClientDraft) => ({
  name: draft.name.trim(),
  redirectUris: draft.redirects
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean),
  ...(draft.audience ? { audience: draft.audience } : {}),
});

export function useKeySheet({ ask, words, create }: KeySheetOptions) {
  const { me, product } = useAdmin();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  const onContinue = (sheet: Open) => {
    if (sheet.kind === 'clients') {
      ask({
        ...words.register(sheet.draft),
        run: async () => {
          await create({ client: clientBody(sheet.draft) });
          close();
        },
      });
    } else {
      ask({
        ...words.create(sheet.kind, sheet.draft),
        run: async () => {
          await create({ key: keyBody(sheet.kind, sheet.draft) });
          close();
        },
      });
    }
  };

  const element = !open ? null : open.kind === 'clients' ? (
    <RegisterClientSheet
      draft={open.draft}
      onDraft={(draft) => setOpen({ kind: 'clients', draft })}
      onContinue={() => onContinue(open)}
      onClose={close}
      audiences={product.features.includes('user-door')}
    />
  ) : (
    <NewKeySheet
      kind={open.kind}
      draft={open.draft}
      onDraft={(draft) => setOpen({ kind: open.kind, draft })}
      roles={me.operator?.roles ?? []}
      onContinue={() => onContinue(open)}
      onClose={close}
    />
  );

  return {
    open: (tab: KeysTab) =>
      setOpen(
        tab === 'clients'
          ? { kind: 'clients', draft: { name: '', redirects: '' } }
          : { kind: tab, draft: emptyKey },
      ),
    element,
  };
}
