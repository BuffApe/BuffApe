// The "New version" chip in the top bar (C3), only while a newer release exists and isn't skipped;
// a security release shows as a warning. On a phone it is its icon alone. It opens What's new.
import { useT } from '@buffcore/i18n/react';
import { Chip } from '../../../components/Chip.tsx';
import { useStudioLook } from '../../../components/look.ts';
import { useVersion } from './VersionProvider.tsx';

export function VersionChipButton({
  security,
  phone,
  onClick,
}: {
  security: boolean;
  phone: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const label = t(security ? 'studio.version.chip.security' : 'studio.version.chip.new');
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      style={{
        background: 'none',
        border: 0,
        padding: 0,
        cursor: 'pointer',
        borderRadius: 'var(--radius-pill)',
      }}
    >
      <Chip
        icon={security ? 'triangle-alert' : 'sparkles'}
        tone={security ? 'attention' : 'brand'}
        size="sm"
      >
        {phone ? null : label}
      </Chip>
    </button>
  );
}

export function VersionChip() {
  const version = useVersion();
  const phone = useStudioLook()?.narrow === true;
  const news = version?.answer?.news;
  if (!version || !news || news.skipped) return null;
  return <VersionChipButton security={news.security} phone={phone} onClick={version.open} />;
}
