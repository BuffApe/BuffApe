// Adding a link to a menu: its name, and where it leads: a page of the site (by record, so a rename
// or a move follows) or a path or address typed in, checked as the server checks it.
import { Button, Select, Sheet, TextField } from '@buffcore/admin-shell';
import { navHref } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import type { NewLink } from './links.ts';

/** A page a link can point at: a record in this language. */
export interface PageChoice {
  itemId: string;
  title: string;
  path: string;
}

export interface LinkSheetProps {
  pages: readonly PageChoice[];
  onAdd: (link: NewLink) => void;
  onClose: () => void;
}

export function LinkSheet({ pages, onAdd, onClose }: LinkSheetProps) {
  const t = useT();
  const [label, setLabel] = useState('');
  const [to, setTo] = useState<'page' | 'address'>(pages.length ? 'page' : 'address');
  const [itemId, setItemId] = useState(pages[0]?.itemId ?? '');
  const [href, setHref] = useState('');
  const [touched, setTouched] = useState(false);
  const address = href.trim();
  const valid = to === 'page' ? Boolean(itemId) : navHref(address);
  const ready = Boolean(label.trim()) && valid;
  return (
    <Sheet
      title={t('publish.admin.nav.addTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('publish.admin.nav.cancel')}
          </Button>
          <Button
            disabled={!ready}
            onClick={() =>
              onAdd({ label: label.trim(), ...(to === 'page' ? { itemId } : { href: address }) })
            }
          >
            {t('publish.admin.nav.add')}
          </Button>
        </>
      }
    >
      <TextField
        label={t('publish.admin.nav.name')}
        value={label}
        maxLength={80}
        onChange={setLabel}
      />
      <Select
        label={t('publish.admin.nav.to')}
        value={to}
        onChange={(v) => setTo(v === 'page' ? 'page' : 'address')}
        options={[
          { value: 'page', label: t('publish.admin.nav.toPage') },
          { value: 'address', label: t('publish.admin.nav.toAddress') },
        ]}
      />
      {to === 'page' ? (
        <Select
          label={t('publish.admin.nav.page')}
          value={itemId}
          onChange={setItemId}
          disabled={!pages.length}
          help={pages.length ? undefined : t('publish.admin.nav.noPages')}
          options={pages.map((p) => ({ value: p.itemId, label: `${p.title} (${p.path})` }))}
        />
      ) : (
        <TextField
          label={t('publish.admin.nav.address')}
          value={href}
          mono
          onChange={(v) => {
            setHref(v);
            setTouched(true);
          }}
          help={t('publish.admin.nav.addressHelp')}
          error={touched && address && !valid ? t('publish.admin.nav.addressBad') : undefined}
        />
      )}
    </Sheet>
  );
}
