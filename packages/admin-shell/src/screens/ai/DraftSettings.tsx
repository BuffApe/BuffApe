// A draft's choice and limits: how it picks among its candidates, which instructions it uses, and
// the limits every candidate shares. A view: the container keeps the draft and saves it.
import { useT } from '@buffcore/i18n/react';
import { Choice } from '../../components/Choice.tsx';
import { Panel } from '../../components/Panel.tsx';
import { Select } from '../../components/Select.tsx';
import { TextField } from '../../components/TextField.tsx';
import {
  CHOOSE_POLICIES,
  type ChoosePolicy,
  type ProfileLimits,
  type PurposeKind,
  REASONING,
  type Reasoning,
} from './profile-types.ts';

export interface DraftSettingsProps {
  kind: PurposeKind;
  choose: ChoosePolicy;
  /** One candidate: nothing to choose between. */
  single: boolean;
  instructions: string;
  /** The instruction versions the product's code has for this purpose. */
  instructionVersions: readonly string[];
  limits: ProfileLimits;
  onChoose: (choose: ChoosePolicy) => void;
  onInstructions: (version: string) => void;
  onLimits: (limits: ProfileLimits) => void;
}

/** A number typed in a field; empty is unset. */
const parse = (text: string) => (text.trim() === '' ? undefined : Number(text));

export function DraftSettings({
  kind,
  choose,
  single,
  instructions,
  instructionVersions,
  limits,
  onChoose,
  onInstructions,
  onLimits,
}: DraftSettingsProps) {
  const t = useT();
  const set = <K extends keyof ProfileLimits>(key: K, value: ProfileLimits[K] | undefined) => {
    const next = { ...limits };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onLimits(next);
  };
  const grid = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
    gap: 'var(--space-3)',
  };
  const cap = limits.dailyCapMicroUsd;
  return (
    <>
      <Panel title={t('admin.ai.profiles.choice')}>
        <Choice
          label={t('admin.ai.profiles.chooseLabel')}
          value={choose}
          disabled={single}
          onChange={onChoose}
          options={CHOOSE_POLICIES.map((p) => ({
            value: p,
            label: t(`admin.ai.profiles.choose.${p}`),
            help: t(`admin.ai.profiles.chooseHelp.${p}`),
          }))}
        />
      </Panel>
      <Panel title={t('admin.ai.profiles.instructionsAndLimits')}>
        <div style={grid}>
          <Select
            label={t('admin.ai.profiles.instructions')}
            value={instructions}
            onChange={onInstructions}
            options={instructionVersions.map((v) => ({
              value: v,
              label: t('admin.ai.profiles.instructionsVersion', { version: v }),
            }))}
          />
          <Select
            label={t('admin.ai.profiles.reasoning')}
            value={limits.reasoning ?? ''}
            onChange={(v) => set('reasoning', v === '' ? undefined : (v as Reasoning))}
            options={[
              { value: '', label: t('admin.ai.profiles.reasoningDefault') },
              ...REASONING.map((r) => ({
                value: r,
                label: t(`admin.ai.profiles.reasoningLevel.${r}`),
              })),
            ]}
          />
        </div>
        <div style={grid}>
          <TextField
            type="number"
            label={t('admin.ai.profiles.maxOut')}
            value={String(limits.maxOutputTokens)}
            onChange={(v) => set('maxOutputTokens', parse(v) ?? 0)}
          />
          <TextField
            type="number"
            label={t('admin.ai.profiles.timeout')}
            value={String(limits.timeoutMs)}
            onChange={(v) => set('timeoutMs', parse(v) ?? 0)}
          />
          {kind === 'stream' && (
            <TextField
              type="number"
              label={t('admin.ai.profiles.firstToken')}
              value={limits.firstTokenMs === undefined ? '' : String(limits.firstTokenMs)}
              onChange={(v) => set('firstTokenMs', parse(v))}
            />
          )}
          {kind !== 'call' && (
            <TextField
              type="number"
              label={t('admin.ai.profiles.maxSteps')}
              value={limits.maxSteps === undefined ? '' : String(limits.maxSteps)}
              onChange={(v) => set('maxSteps', parse(v))}
            />
          )}
          <TextField
            type="number"
            label={t('admin.ai.profiles.dailyCap')}
            help={t('admin.ai.profiles.dailyCapHelp')}
            value={cap === undefined ? '' : String(cap / 1_000_000)}
            onChange={(v) => {
              const usd = parse(v);
              set('dailyCapMicroUsd', usd === undefined ? undefined : Math.round(usd * 1_000_000));
            }}
          />
        </div>
      </Panel>
    </>
  );
}
