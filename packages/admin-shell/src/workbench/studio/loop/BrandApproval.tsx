import type { T } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { agentLabel } from '../../app/agents.ts';

/** A starter's name; nothing for a look of the product's own, which has no catalog name. */
export function baseName(base: string, t: T): string | undefined {
  const key = `studio.loop.brand.base.${base}`;
  const name = t(key);
  return name === key ? undefined : name;
}

/** "Starts from <starter>", or nothing when the starter has no name to show. */
export function brandFrom(base: string, t: T): string {
  const name = baseName(base, t);
  return name ? t('studio.loop.brand.from', { base: name }) : '';
}

export function BrandChangedCard({ changed }: { changed?: boolean }) {
  const t = useT();
  return changed ? (
    <Banner tone="attention" icon="shield-check">
      {t('studio.loop.brand.changed')}
    </Banner>
  ) : null;
}

export interface BrandApproval {
  name: string;
  at: string;
  direction: string;
  commit: string;
  agent?: string;
  forYou?: boolean;
}

export function BrandApprovalCard({
  approval,
  onChange,
}: {
  approval: BrandApproval;
  onChange?: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(
    new Date(approval.at),
  );
  return (
    <Banner
      tone="success"
      icon="shield-check"
      title={
        approval.agent
          ? t(approval.forYou === true ? 'studio.auto.chosen' : 'studio.auto.chosenFor', {
              agent: agentLabel(approval.agent),
              by: approval.name,
            })
          : t('studio.loop.design.approvedBy', { name: approval.name })
      }
    >
      {t('studio.loop.design.approvedLine', {
        when,
        direction: approval.direction,
        commit: approval.commit,
      })}
      {approval.agent && onChange && (
        <Button size="sm" variant="ghost" onClick={onChange}>
          {t('studio.auto.change')}
        </Button>
      )}
    </Banner>
  );
}
