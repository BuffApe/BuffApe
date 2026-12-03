// The app inside the approved drawing, used as sample content for the real preview frame.
import type { ReactNode } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { bodyText, captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import type { SimpleData } from './studio-simple-data.ts';

type Screen = SimpleData['screens'][number];

const line = { ...bodyText, margin: 0, color: 'var(--text-body)' } as const;
const heading = {
  margin: 0,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-title)',
  color: 'var(--text-strong)',
} as const;

function Bar({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        padding: 'var(--space-4)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        background: 'var(--surface-page)',
      }}
    >
      <div style={heading}>{children}</div>
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        padding: 'var(--space-3)',
        background: 'var(--surface-page)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-panel)',
        display: 'grid',
        gap: 'var(--space-1)',
      }}
    >
      {children}
    </div>
  );
}

/** The product's screens, as the sample draws them. */
export function DrawnNotes({ screen, app }: { screen: Screen; app: SimpleData['app'] }) {
  const body = (children: ReactNode) => (
    <div
      style={{
        padding: 'var(--space-4)',
        display: 'grid',
        gap: 'var(--space-3)',
        alignContent: 'start',
      }}
    >
      {children}
    </div>
  );
  if (screen === 'welcome') {
    return (
      <>
        <Bar>{app.title}</Bar>
        {body(
          <>
            <p style={line}>{app.welcome}</p>
            <Button fullWidth>{app.start}</Button>
          </>,
        )}
      </>
    );
  }
  if (screen === 'empty') {
    return (
      <>
        <Bar>{app.title}</Bar>
        {body(
          <>
            <p style={line}>{app.empty}</p>
            <Button fullWidth>{app.start}</Button>
          </>,
        )}
      </>
    );
  }
  if (screen === 'write' || screen === 'suggest') {
    return (
      <>
        <Bar>{app.writeTitle}</Bar>
        {body(
          <>
            <Card>
              <strong style={{ ...line, color: 'var(--text-strong)' }}>{app.note.title}</strong>
              <span style={line}>{app.note.body}</span>
            </Card>
            {screen === 'suggest' && <p style={captionText}>{app.suggested}</p>}
          </>,
        )}
      </>
    );
  }
  return (
    <>
      <Bar>{app.title}</Bar>
      {body(
        app.notes.map((note) => (
          <Card key={note.title}>
            <strong style={{ ...line, color: 'var(--text-strong)' }}>{note.title}</strong>
            <span
              style={{
                ...line,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {note.preview}
            </span>
          </Card>
        )),
      )}
    </>
  );
}

/** The console the team uses, as the sample draws it: its menu and the screen a step shows. */
export function DrawnConsole({ console: drawn }: { console: SimpleData['console'] }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'calc(var(--width-margin) * .5) minmax(0, 1fr)',
        blockSize: '100%',
        background: 'var(--surface-page)',
      }}
    >
      <nav
        style={{
          display: 'grid',
          alignContent: 'start',
          gap: 'var(--space-2)',
          padding: 'var(--space-4)',
          borderInlineEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        }}
      >
        <strong style={{ ...line, color: 'var(--text-strong)' }}>{drawn.title}</strong>
        {drawn.menu.map((item) => (
          <span key={item} style={captionText}>
            {item}
          </span>
        ))}
      </nav>
      <div style={{ padding: 'var(--space-6)', display: 'grid', gap: 'var(--space-3)' }}>
        <div style={heading}>{drawn.heading}</div>
        {drawn.rows.map((row) => (
          <Card key={row.title}>
            <strong style={{ ...line, color: 'var(--text-strong)' }}>{row.title}</strong>
            <span style={captionText}>{row.detail}</span>
          </Card>
        ))}
      </div>
    </div>
  );
}
