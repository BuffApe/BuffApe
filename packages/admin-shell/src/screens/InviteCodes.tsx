// Admin › Invite codes: create one; the code is shown once. Owner only.
import { createInviteCode } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { type FormEvent, useState } from 'react';
import { useAdmin } from '../admin-context.ts';
import { ActionBar } from '../components/ActionBar.tsx';
import { Banner } from '../components/Banner.tsx';
import { Button } from '../components/Button.tsx';
import { useConfirm } from '../components/ConfirmDialog.tsx';
import { CopyButton } from '../components/CopyButton.tsx';
import { Page } from '../components/Page.tsx';
import { Panel } from '../components/Panel.tsx';
import { useDescribeError } from '../components/states.tsx';
import { bodyText, captionText } from '../components/styles.ts';
import { TextField } from '../components/TextField.tsx';
import { useFormat } from '../hooks.ts';

const FORM_ID = 'invite-code-form';

const wholeIn = (text: string, min: number, max: number) => {
  const n = Number(text);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export interface CreatedCode {
  code: string;
  expiresAt: string;
}

export interface InviteCodesViewProps {
  /** The code just created: shown this once. */
  created?: CreatedCode | null;
  onDismissCreated: () => void;
  onCreate: (uses: number, expiresInDays: number) => void;
}

export function InviteCodesView({ created, onDismissCreated, onCreate }: InviteCodesViewProps) {
  const t = useT();
  const f = useFormat();
  const [uses, setUses] = useState('1');
  const [days, setDays] = useState('30');
  const [tried, setTried] = useState(false);
  const usesOk = wholeIn(uses, 1, 500);
  const daysOk = wholeIn(days, 1, 365);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (usesOk !== null && daysOk !== null) onCreate(usesOk, daysOk);
  };
  return (
    <>
      <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{t('admin.invites.intro')}</span>
      {created && (
        <Panel title={t('admin.invites.createdTitle')}>
          <code
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--font-size-heading-3)',
              lineHeight: 'var(--line-height-heading-3)',
              color: 'var(--text-strong)',
              letterSpacing: 'var(--tracking-caps)',
            }}
          >
            {created.code}
          </code>
          <Banner tone="attention">{t('admin.invites.createdHelp')}</Banner>
          <span style={captionText}>
            {t('admin.invites.expires', { date: f.dateTime(created.expiresAt) })}
          </span>
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <CopyButton
              text={created.code}
              label={t('admin.invites.copy')}
              copiedLabel={t('admin.common.copied')}
            />
            <Button variant="ghost" size="sm" onClick={onDismissCreated}>
              {t('admin.common.done')}
            </Button>
          </div>
        </Panel>
      )}
      <Panel title={t('admin.invites.newTitle')}>
        <form
          id={FORM_ID}
          onSubmit={submit}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))',
            gap: 'var(--space-4)',
          }}
        >
          <TextField
            label={t('admin.invites.uses')}
            type="number"
            min={1}
            max={500}
            value={uses}
            onChange={setUses}
            help={t('admin.invites.usesHelp')}
            {...(tried && usesOk === null ? { error: t('admin.invites.invalidUses') } : {})}
          />
          <TextField
            label={t('admin.invites.days')}
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={setDays}
            help={t('admin.invites.daysHelp')}
            {...(tried && daysOk === null ? { error: t('admin.invites.invalidDays') } : {})}
          />
        </form>
      </Panel>
    </>
  );
}

export function InviteCodesScreen() {
  const t = useT();
  const f = useFormat();
  const { api } = useAdmin();
  const describe = useDescribeError();
  const create = useAction(api, createInviteCode, []);
  const confirm = useConfirm(describe);
  const [created, setCreated] = useState<CreatedCode | null>(null);

  const onCreate = (uses: number, expiresInDays: number) =>
    confirm.ask({
      title: t('admin.invites.confirm.title'),
      changes: [
        t('admin.invites.confirm.change', {
          uses,
          date: f.dateTime(new Date(Date.now() + expiresInDays * 86_400_000).toISOString()),
        }),
      ],
      undo: t('admin.invites.confirm.undo'),
      ok: t('admin.invites.create'),
      run: async () => setCreated(await create.mutateAsync({ body: { uses, expiresInDays } })),
    });

  return (
    <Page
      actionBar={
        <ActionBar
          primary={
            <Button type="submit" form={FORM_ID} icon="plus">
              {t('admin.invites.create')}
            </Button>
          }
        />
      }
    >
      {confirm.notice}
      <InviteCodesView
        created={created}
        onDismissCreated={() => setCreated(null)}
        onCreate={onCreate}
      />
      {confirm.dialog}
    </Page>
  );
}
