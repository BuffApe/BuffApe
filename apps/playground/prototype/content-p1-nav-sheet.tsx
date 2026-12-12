// Draft P1: adding a link to a menu: its name, and where it leads, a page of the site (picked from
// the language's pages, so a rename or a move follows) or a path or address typed in. A view only.
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Select } from '../../../packages/admin-shell/src/components/Select.tsx';
import { Sheet } from '../../../packages/admin-shell/src/components/Sheet.tsx';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import { useP1T } from './content-p1-words.ts';

const tap = () => {};

export interface NavAddSheetProps {
  /** What the link leads to: a page picked, or an address typed. */
  to: 'page' | 'address';
  pages: readonly { id: string; title: string; path: string }[];
}

export function NavAddSheet({ to, pages }: NavAddSheetProps) {
  const t = useP1T();
  return (
    <Sheet
      title={t('p1.nav.addTitle')}
      onClose={tap}
      footer={
        <>
          <Button variant="secondary" onClick={tap}>
            {t('p1.nav.cancel')}
          </Button>
          <Button onClick={tap}>{t('p1.nav.add')}</Button>
        </>
      }
    >
      <TextField
        label={t('p1.nav.name')}
        value={to === 'page' ? 'Changelog' : 'Status'}
        maxLength={80}
      />
      <Select
        label={t('p1.nav.to')}
        value={to}
        onChange={tap}
        options={[
          { value: 'page', label: t('p1.nav.toPage') },
          { value: 'address', label: t('p1.nav.toAddress') },
        ]}
      />
      {to === 'page' ? (
        <Select
          label={t('p1.nav.page')}
          value={pages[1]?.id ?? ''}
          onChange={tap}
          options={pages.map((p) => ({ value: p.id, label: `${p.title} (${p.path})` }))}
        />
      ) : (
        <TextField
          label={t('p1.nav.address')}
          value="https://status.example.com"
          mono
          help={t('p1.nav.addressHelp')}
        />
      )}
    </Sheet>
  );
}
