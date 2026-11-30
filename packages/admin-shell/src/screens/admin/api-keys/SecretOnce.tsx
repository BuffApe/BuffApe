// A key or a client secret just made, shown this once with a way to copy it. After Done the
// console shows only its prefix (a key) or that it is set (a client): it's kept only as a hash.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { CopyButton } from '../../../components/CopyButton.tsx';
import { KV } from '../../../components/KV.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { captionText, monoText } from '../../../components/styles.ts';
import { useFormat } from '../../../hooks.ts';
import type { NewSecret } from './types.ts';

const secretText = {
  ...monoText,
  fontSize: 'var(--font-size-body-sm)',
  lineHeight: 'var(--line-height-body-sm)',
  color: 'var(--text-strong)',
  overflowWrap: 'anywhere',
  padding: 'var(--space-2) var(--space-3)',
  background: 'var(--surface-sunken)',
  borderRadius: 'var(--radius-xs)',
} as const;

export interface SecretOnceProps {
  created: NewSecret;
  /** For a gateway key: the base URL an OpenAI client is pointed at. */
  gatewayUrl?: string;
  onDone: () => void;
}

export function SecretOnce({ created, gatewayUrl, onDone }: SecretOnceProps) {
  const t = useT();
  const f = useFormat();
  const facts: [string, string][] = [];
  if (created.kind === 'client') facts.push([t('admin.connect.once.clientId'), created.clientId]);
  if (created.kind === 'gateway' && gatewayUrl)
    facts.push([t('admin.connect.once.baseUrl'), gatewayUrl]);
  return (
    <Panel title={t(`admin.connect.once.title.${created.kind}`, { name: created.name })}>
      <code translate="no" style={secretText}>
        {created.secret}
      </code>
      <Banner tone="attention">{t(`admin.connect.once.help.${created.kind}`)}</Banner>
      {facts.length > 0 && (
        <KV
          items={facts.map(([k, v]) => [
            k,
            <span key={k} translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
              {v}
            </span>,
          ])}
        />
      )}
      {created.kind !== 'client' && (
        <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
          {t(`admin.connect.once.use.${created.kind}`, { date: f.dateTime(created.expiresAt) })}
        </span>
      )}
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <CopyButton
          text={created.secret}
          label={t('admin.connect.once.copy')}
          copiedLabel={t('admin.common.copied')}
        />
        <Button variant="ghost" size="sm" onClick={onDone}>
          {t('admin.connect.once.done')}
        </Button>
      </div>
    </Panel>
  );
}
