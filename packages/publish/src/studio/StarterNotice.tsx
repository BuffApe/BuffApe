// The console's one-time notice of the starter drafts (P3 "Console: the starter drafts"): which
// piece's templates made them and that nothing is public, a link to the drafts, and Close, after
// which it never shows again for that piece. Nothing shows while there's nothing new to say.
import { Banner, Button, useAdmin } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import * as c from './contract.ts';

export function StarterNotice({ onOpen }: { onOpen: () => void }) {
  const { api } = useAdmin();
  const t = useT();
  const read = useRoute(api, c.getStarters, {});
  const close = useAction(api, c.dismissStarters, [c.getStarters.path]);
  const first = read.data?.starters[0];
  if (!first) return null;
  return (
    <Banner
      tone="success"
      icon="sparkles"
      title={t('publish.admin.starters.title', { count: first.made.length })}
      onDismiss={() => close.mutate({ body: { piece: first.piece } })}
      dismissLabel={t('publish.admin.starters.close')}
      action={
        <Button variant="secondary" size="sm" onClick={onOpen}>
          {t('publish.admin.starters.open')}
        </Button>
      }
    >
      {t('publish.admin.starters.line', {
        templates: [...new Set(first.made.map((m) => m.template))].join(', '),
      })}
    </Banner>
  );
}
