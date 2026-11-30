// AI › Calls' filters: purpose, result, and a reference the product attached (a session or lesson ID).
import { AI_STATUSES } from '@buffcore/contracts/ai';
import { useT } from '@buffcore/i18n/react';
import { type FormEvent, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Select } from '../../components/Select.tsx';
import { TextField } from '../../components/TextField.tsx';
import type { AiCallFilters, AiStatus } from './types.ts';

export interface CallFiltersProps {
  value: AiCallFilters;
  onApply: (filters: AiCallFilters) => void;
}

/** The filters, applied together; an empty field filters nothing. */
export function CallFilters({ value, onApply }: CallFiltersProps) {
  const t = useT();
  const [purpose, setPurpose] = useState(value.purpose ?? '');
  const [status, setStatus] = useState<string>(value.status ?? '');
  const [ref, setRef] = useState(value.ref ?? '');
  const apply = (e: FormEvent) => {
    e.preventDefault();
    onApply({
      ...(purpose.trim() ? { purpose: purpose.trim() } : {}),
      ...(status ? { status: status as AiStatus } : {}),
      ...(ref.trim() ? { ref: ref.trim() } : {}),
    });
  };
  return (
    <form
      onSubmit={apply}
      aria-label={t('admin.ai.filters')}
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
        gap: 'var(--space-3)',
        alignItems: 'end',
      }}
    >
      <TextField label={t('admin.ai.cols.purpose')} value={purpose} onChange={setPurpose} mono />
      <Select
        label={t('admin.ai.cols.status')}
        value={status}
        onChange={setStatus}
        options={[
          { value: '', label: t('admin.ai.anyStatus') },
          ...AI_STATUSES.map((s) => ({ value: s, label: t(`admin.ai.statuses.${s}`) })),
        ]}
      />
      <TextField
        label={t('admin.ai.reference')}
        placeholder={t('admin.ai.referenceHint')}
        value={ref}
        onChange={setRef}
        mono
      />
      <div>
        <Button type="submit" variant="secondary" icon="filter">
          {t('admin.common.apply')}
        </Button>
      </div>
    </form>
  );
}
