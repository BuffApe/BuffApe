// A centered card on the canvas for the sign-in views, and the full-page message built on it.
import type { ReactNode } from 'react';
import { EnvBadge, type Environment } from '../../components/EnvBadge.tsx';
import { AppearanceControl } from '../../components/ModeToggle.tsx';
import { panelSurface } from '../../components/styles.ts';

interface CardProps {
  product: string;
  env: Environment;
  title: string;
  children: ReactNode;
}

/** A centered card on the canvas, with the product and the environment always visible. */
export function AuthCard({ product, env, title, children }: CardProps) {
  return (
    <div
      className="ac-auth-card"
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-6)',
        background: 'var(--surface-canvas)',
        color: 'var(--text-body)',
        fontFamily: 'var(--font-body)',
      }}
    >
      <main
        style={{
          ...panelSurface,
          width: 'calc(var(--width-page) * 0.6)',
          maxWidth: '100%',
          padding: 'var(--space-8) var(--space-6)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-5)',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}
        >
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 'var(--weight-heading)',
              color: 'var(--text-strong)',
            }}
          >
            {product}
          </span>
          <EnvBadge env={env} />
          <span style={{ marginInlineStart: 'auto' }}>
            <AppearanceControl />
          </span>
        </div>
        <h1
          style={{
            margin: 0,
            fontFamily: 'var(--font-display)',
            fontSize: 'var(--font-size-heading-3)',
            lineHeight: 'var(--line-height-heading-3)',
            fontWeight: 'var(--weight-heading)',
            color: 'var(--text-strong)',
          }}
        >
          {title}
        </h1>
        {children}
      </main>
    </div>
  );
}

/** A full-page message before the console can show (loading, or the API is unreachable). */
export function GateView({ product, env, title, children }: CardProps) {
  return (
    <AuthCard product={product} env={env} title={title}>
      {children}
    </AuthCard>
  );
}
