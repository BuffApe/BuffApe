// What removing a passkey asks first: what stops working, what is left, how to undo it. The
// container adds the write; the prototype's scenes show the same words.
import { useT } from '@buffcore/i18n/react';
import type { ConfirmWords } from '../content/confirms.ts';
import type { Passkey, PasskeyPolicy } from './types.ts';

export function useRemovePasskeyWords() {
  const t = useT();
  return (passkey: Passkey, left: number, policy: PasskeyPolicy, product: string): ConfirmWords => {
    const name = passkey.name;
    const after =
      left > 0
        ? t('admin.you.remove.left', { count: left })
        : policy === 'require'
          ? t('admin.you.remove.lastRequire', { product })
          : t('admin.you.remove.lastOffer');
    return {
      title: t('admin.you.remove.title', { name }),
      changes: [t('admin.you.remove.stops', { name }), after],
      undo: t('admin.you.remove.undo'),
      ok: t('admin.you.remove.ok'),
      danger: true,
      done: t('admin.you.remove.done', { name }),
    };
  };
}
