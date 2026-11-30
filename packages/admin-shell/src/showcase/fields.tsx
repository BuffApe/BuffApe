// The showcase of the console's fields: text, text areas, selects, choices, setting rows and tabs.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Choice } from '../components/Choice.tsx';
import { Select } from '../components/Select.tsx';
import { SettingRow } from '../components/SettingRow.tsx';
import { Switch } from '../components/Switch.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { TextArea } from '../components/TextArea.tsx';
import { TextField } from '../components/TextField.tsx';
import { Board, State, tap } from './board.tsx';

const field: CSSProperties = {
  width: 'var(--width-margin)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-3)',
};

export function TextFieldShowcase() {
  const t = useT();
  const label = t('admin.showcase.sample.email');
  return (
    <Board name="TextField">
      <State label={t('admin.showcase.state.empty')}>
        <div style={field}>
          <TextField label={label} placeholder={t('admin.showcase.sample.emailHint')} />
        </div>
      </State>
      <State label={t('admin.showcase.state.filledWithHelp')}>
        <div style={field}>
          <TextField
            label={label}
            value="ada@example.test"
            onChange={tap}
            help={t('admin.showcase.sample.help')}
          />
        </div>
      </State>
      <State label={t('admin.showcase.state.error')}>
        <div style={field}>
          <TextField
            label={label}
            value="ada@"
            onChange={tap}
            error={t('admin.showcase.sample.emailError')}
          />
        </div>
      </State>
      <State label={t('admin.showcase.state.disabled')}>
        <div style={field}>
          <TextField label={label} value="ada@example.test" disabled />
        </div>
      </State>
      <State label={t('admin.showcase.state.monoSearch')}>
        <div style={field}>
          <TextField
            label={t('admin.showcase.sample.key')}
            value="ak_test_0000"
            onChange={tap}
            mono
          />
          <TextField
            type="search"
            label={t('admin.showcase.sample.search')}
            placeholder={t('admin.showcase.sample.search')}
          />
        </div>
      </State>
    </Board>
  );
}

export function TextAreaShowcase() {
  const t = useT();
  const label = t('admin.showcase.sample.note');
  return (
    <Board name="TextArea">
      <State label={t('admin.showcase.state.empty')}>
        <div style={field}>
          <TextArea label={label} placeholder={t('admin.showcase.sample.noteHint')} />
        </div>
      </State>
      <State label={t('admin.showcase.state.filledWithHelp')}>
        <div style={field}>
          <TextArea
            label={label}
            value={t('admin.showcase.sample.noteText')}
            onChange={tap}
            help={t('admin.showcase.sample.help')}
          />
        </div>
      </State>
      <State label={t('admin.showcase.state.error')}>
        <div style={field}>
          <TextArea label={label} value="" error={t('admin.showcase.sample.required')} />
        </div>
      </State>
      <State label={t('admin.showcase.state.disabled')}>
        <div style={field}>
          <TextArea label={label} value={t('admin.showcase.sample.noteText')} disabled />
        </div>
      </State>
    </Board>
  );
}

export function SelectShowcase() {
  const t = useT();
  const options = [
    { value: 'en', label: t('admin.showcase.sample.english') },
    { value: 'es', label: t('admin.showcase.sample.spanish') },
  ];
  const label = t('admin.showcase.sample.language');
  return (
    <Board name="Select">
      <State label={t('admin.showcase.state.withHelp')}>
        <Select
          label={label}
          value="en"
          options={options}
          onChange={tap}
          help={t('admin.showcase.sample.help')}
        />
      </State>
      <State label={t('admin.showcase.state.small')}>
        <Select label={label} value="es" options={options} onChange={tap} size="sm" />
      </State>
      <State label={t('admin.showcase.state.disabled')}>
        <Select label={label} value="en" options={options} onChange={tap} disabled />
      </State>
    </Board>
  );
}

export function ChoiceShowcase() {
  const t = useT();
  const options = [
    {
      value: 'now',
      label: t('admin.showcase.sample.now'),
      help: t('admin.showcase.sample.nowHelp'),
    },
    {
      value: 'later',
      label: t('admin.showcase.sample.later'),
      help: t('admin.showcase.sample.laterHelp'),
    },
  ] as const;
  const label = t('admin.showcase.sample.when');
  return (
    <Board name="Choice">
      <State label={t('admin.showcase.state.chosen')}>
        <div style={field}>
          <Choice label={label} value="now" options={options} onChange={tap} />
        </div>
      </State>
      <State label={t('admin.showcase.state.disabled')}>
        <div style={field}>
          <Choice label={label} value="later" options={options} onChange={tap} disabled />
        </div>
      </State>
    </Board>
  );
}

export function SettingRowShowcase() {
  const t = useT();
  return (
    <Board name="SettingRow">
      <State label={t('admin.showcase.state.rows')} wide>
        <div>
          <SettingRow first label={t('admin.showcase.sample.emails')}>
            <Switch on label={t('admin.showcase.sample.emails')} onChange={tap} />
          </SettingRow>
          <SettingRow
            label={t('admin.showcase.sample.digest')}
            help={t('admin.showcase.sample.digestHelp')}
          >
            <Switch label={t('admin.showcase.sample.digest')} onChange={tap} />
          </SettingRow>
          <SettingRow label={t('admin.showcase.sample.noControl')} />
        </div>
      </State>
    </Board>
  );
}

export function TabsShowcase() {
  const t = useT();
  const tabs = [
    ['overview', t('admin.showcase.sample.overview')],
    ['history', t('admin.showcase.sample.history')],
    ['settings', t('admin.showcase.sample.settings')],
  ] as const;
  return (
    <Board name="Tabs">
      <State label={t('admin.showcase.state.first')} wide>
        <Tabs tabs={tabs} value="overview" onChange={tap} label={t('admin.showcase.sample.tabs')} />
      </State>
      <State label={t('admin.showcase.state.other')} wide>
        <Tabs tabs={tabs} value="history" onChange={tap} label={t('admin.showcase.sample.tabs')} />
      </State>
    </Board>
  );
}
