// The search box of a People list: type, press Enter (or Search); Clear starts over.
import { useT } from '@buffcore/i18n/react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { TextField } from '../../components/TextField.tsx';

export interface SearchFormProps {
  /** Names the search for screen readers: "Find an account". */
  label: string;
  /** The field's label: what can be typed. */
  field: string;
  /** What the list is searched for now. */
  value: string;
  onSearch: (q: string) => void;
  /** Filters beside the field. */
  children?: ReactNode;
}

export function SearchForm({ label, field, value, onSearch, children }: SearchFormProps) {
  const t = useT();
  const [text, setText] = useState(value);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch(text.trim());
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a form with role="search" is the search landmark and still submits
    <form
      role="search"
      aria-label={label}
      onSubmit={submit}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-3)',
        alignItems: 'end',
      }}
    >
      <TextField
        label={field}
        type="search"
        value={text}
        onChange={setText}
        maxLength={100}
        style={{ flex: '1 1 16rem' }}
      />
      {children}
      <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
        <Button type="submit" variant="secondary" icon="search">
          {t('admin.people.search')}
        </Button>
        {value && (
          <Button
            variant="ghost"
            onClick={() => {
              setText('');
              onSearch('');
            }}
          >
            {t('admin.common.clear')}
          </Button>
        )}
      </div>
    </form>
  );
}
