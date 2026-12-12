// Draft P2's code parts: the box, its lines and the copy button, shared by code and code group.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { codeText, control, hairline } from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

export function CopyCode({ phone }: { phone?: boolean }) {
  const t = useP2T();
  return (
    <a
      href="#top"
      style={{ ...control(phone), color: 'var(--text-muted)', paddingInline: 'var(--space-2)' }}
    >
      <Icon name="copy" size="var(--icon-sm)" />
      {t('p2.code.copy')}
    </a>
  );
}

export const codeBox = {
  border: hairline,
  borderRadius: 'var(--radius-md)',
  background: 'var(--surface-sunken)',
  overflow: 'hidden',
} as const;

export function CodeLines({ text }: { text: string }) {
  return (
    <pre style={{ ...codeText, margin: 0, padding: 'var(--space-4)', overflowX: 'auto' }}>
      <code translate="no">{text}</code>
    </pre>
  );
}
