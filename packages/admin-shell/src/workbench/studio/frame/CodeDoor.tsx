import {
  codeExchangeBodySchema,
  codeExchangeReplySchema,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/states.tsx';
import { TextField } from '../../../components/TextField.tsx';

export interface CodeDoorProps {
  /** What the person typed. */
  code: string;
  /** The code was wrong or had expired: one sentence, and the field kept. */
  wrong?: boolean;
  /** How long a printed code lasts. */
  minutes: number;
  /** Changes after each refusal, including a second refused attempt. */
  refocus?: number;
  onCode?: (code: string) => void;
  onContinue?: (code: string) => void;
}

export function CodeDoor({ code, wrong, minutes, refocus, onCode, onContinue }: CodeDoorProps) {
  const t = useT();
  return (
    <main
      style={{
        minHeight: '100%',
        display: 'grid',
        placeItems: 'center',
        padding: 'var(--space-6)',
        background: 'var(--surface-page)',
      }}
    >
      <div
        style={{ display: 'grid', gap: 'var(--space-2)', width: 'min(100%, var(--width-page))' }}
      >
        <EmptyState icon="key-round" title={t('workbench.trouble.refused')} />
        <CodeForm
          code={code}
          wrong={wrong}
          minutes={minutes}
          refocus={refocus}
          onCode={onCode}
          onContinue={onContinue}
        />
      </div>
    </main>
  );
}

function CodeForm({ code, wrong, minutes, refocus, onCode, onContinue }: CodeDoorProps) {
  const t = useT();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (refocus) form.current?.querySelector('input')?.focus();
  }, [refocus]);
  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        onContinue?.(code);
      }}
      style={{ display: 'grid', gap: 'var(--space-3)', justifyItems: 'center' }}
    >
      <TextField
        mono
        label={t('workbench.code.label')}
        value={code}
        onChange={onCode}
        autoComplete="one-time-code"
        help={wrong ? undefined : t('workbench.code.lasts', { minutes })}
        error={wrong ? t('workbench.code.wrong') : undefined}
        style={{ width: 'min(100%, 20rem)' }}
      />
      <Button type="submit" disabled={!onContinue}>
        {t('workbench.code.continue')}
      </Button>
    </form>
  );
}

/** The local page remembers admission for this tab; hosts keep their own door. */
export function useCodeDoor(fetch = globalThis.fetch) {
  const [code, onCode] = useState('');
  const [refocus, refused] = useState(0);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const onContinue = async (code: string) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const res = await fetch(workbenchApi.code, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(codeExchangeBodySchema.parse({ code })),
      });
      if (!res.ok) throw new Error();
      const { token } = codeExchangeReplySchema.parse(await res.json());
      returnToStudio(token);
    } catch {
      refused((count) => count + 1);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return { code, onCode, refocus, wrong: refocus > 0, onContinue: busy ? undefined : onContinue };
}

function returnToStudio(token: string): void {
  if (document.getElementById('root')?.hasAttribute('data-local-studio')) {
    try {
      // Shared with the CLI's local page bootstrap; never localStorage or a cookie.
      sessionStorage.setItem('ape.studio.token', token);
      location.reload();
      return;
    } catch {
      // With storage disabled, the printed-address path still admits this page in memory.
    }
  }
  location.replace(`/?token=${encodeURIComponent(token)}${location.hash}`);
}
