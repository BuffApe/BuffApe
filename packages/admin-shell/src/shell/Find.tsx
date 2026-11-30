// Ctrl/Cmd+K and the header button open the same local page picker.
import { useT } from '@buffcore/i18n/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '../components/IconButton.tsx';
import type { RailSection } from '../components/Rail.tsx';
import { FindDialog } from './FindDialog.tsx';

export function Find({
  sections,
  onGo,
}: {
  sections: readonly RailSection[];
  onGo: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  return (
    <>
      <IconButton icon="search" label={t('admin.find.open')} onClick={() => setOpen(true)} />
      {open &&
        createPortal(
          <FindDialog sections={sections} onGo={onGo} onClose={() => setOpen(false)} />,
          // A phone's native rail dialog is in the top layer: keep Find above it, and its opener alive.
          document.activeElement?.closest('dialog[open]') ?? document.body,
        )}
    </>
  );
}
