// What an account's v0.5 tabs share: the tab's body (a line saying what it holds, the last
// change's notice, the content, the question being asked) and the small text styles.
import type { CSSProperties, ReactNode } from 'react';
import { bodyText, captionText } from '../../../components/styles.ts';

export const caption: CSSProperties = { ...captionText, fontWeight: 'var(--weight-regular)' };
export const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;

export function TabBody({
  sub,
  notice,
  overlay,
  children,
}: {
  sub: string;
  notice?: ReactNode;
  overlay?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{sub}</span>
      {notice}
      {children}
      {overlay}
    </div>
  );
}
