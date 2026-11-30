// The showcase of the fields and choices: TextField, OptionList, SettingRow, BigChoice, StepPath
// and TimeSelect, each state side by side.
import { useLocale, useT } from '@buffcore/i18n/react';
import {
  BigChoice,
  OptionList,
  SettingRow,
  StepPath,
  Switch,
  TextField,
  TimeSelect,
} from '@buffcore/ui';
import { Board, noop, State } from './board.tsx';

export function TextFieldShowcase() {
  const t = useT();
  const label = t('shell.showcase.sample.email');
  const value = t('shell.showcase.sample.emailValue');
  return (
    <Board name="textField">
      <State label="empty">
        <TextField
          label={label}
          value=""
          placeholder={t('shell.showcase.sample.emailValue')}
          onChange={noop}
        />
      </State>
      <State label="filled">
        <TextField label={label} value={value} onChange={noop} />
      </State>
      <State label="help">
        <TextField
          label={label}
          value={value}
          help={t('shell.showcase.sample.help')}
          onChange={noop}
        />
      </State>
      <State label="error">
        <TextField
          label={label}
          value={t('shell.showcase.sample.wrongEmail')}
          error={t('shell.showcase.sample.error')}
          onChange={noop}
        />
      </State>
      <State label="disabled">
        <TextField label={label} value={value} disabled />
      </State>
      <State label="password">
        <TextField
          label={t('shell.showcase.sample.password')}
          value={t('shell.showcase.sample.passwordValue')}
          type="password"
          onChange={noop}
        />
      </State>
      <State label="multiline" wide>
        <TextField
          label={t('shell.showcase.sample.note')}
          value={t('shell.showcase.sample.sentence')}
          multiline
          rows={3}
          onChange={noop}
        />
      </State>
    </Board>
  );
}

export function OptionListShowcase() {
  const t = useT();
  const options = [
    { id: 'a', label: t('shell.showcase.sample.optionA'), sub: t('shell.showcase.sample.subA') },
    { id: 'b', label: t('shell.showcase.sample.optionB'), sub: t('shell.showcase.sample.subB') },
    { id: 'c', label: t('shell.showcase.sample.optionC'), icon: 'moon' as const },
  ];
  const label = t('shell.showcase.sample.choose');
  return (
    <Board name="optionList">
      <State label="nothingSelected">
        <OptionList label={label} options={options} onSelect={noop} />
      </State>
      <State label="selected">
        <OptionList label={label} options={options} selected="b" onSelect={noop} />
      </State>
      <State label="columns" wide>
        <OptionList label={label} options={options} selected="a" columns={3} onSelect={noop} />
      </State>
    </Board>
  );
}

export function SettingRowShowcase() {
  const t = useT();
  return (
    <Board name="settingRow">
      <State label="withControl" wide>
        <SettingRow first label={t('shell.showcase.sample.reminders')} icon="bell">
          <Switch label={t('shell.showcase.sample.reminders')} on onChange={noop} />
        </SettingRow>
      </State>
      <State label="help" wide>
        <SettingRow
          first
          label={t('shell.showcase.sample.language')}
          help={t('shell.showcase.sample.help')}
          icon="globe"
          onPress={noop}
        />
      </State>
      <State label="plain" wide>
        <SettingRow first label={t('shell.showcase.sample.settings')} onPress={noop} />
      </State>
    </Board>
  );
}

export function BigChoiceShowcase() {
  const t = useT();
  return (
    <Board name="bigChoice">
      <State label="withSub">
        <BigChoice
          icon="user-plus"
          title={t('shell.showcase.sample.optionA')}
          sub={t('shell.showcase.sample.subA')}
          onPress={noop}
        />
      </State>
      <State label="plain">
        <BigChoice icon="users" title={t('shell.showcase.sample.optionB')} onPress={noop} />
      </State>
    </Board>
  );
}

export function StepPathShowcase() {
  const t = useT();
  const { locale } = useLocale();
  const n = new Intl.NumberFormat(locale);
  const steps = (current: number, total: number) => ({
    total,
    current,
    label: t('shell.showcase.sample.stepOf', { step: current + 1, total }),
    caption: t('shell.showcase.sample.stepCaption', {
      step: n.format(current + 1),
      total: n.format(total),
    }),
  });
  return (
    <Board name="stepPath">
      <State label="first" wide>
        <StepPath {...steps(0, 5)} />
      </State>
      <State label="middle" wide>
        <StepPath {...steps(2, 5)} />
      </State>
      <State label="done" wide>
        <StepPath total={5} current={5} label={t('shell.showcase.state.done')} />
      </State>
    </Board>
  );
}

export function TimeSelectShowcase() {
  const t = useT();
  const { locale } = useLocale();
  const shared = {
    label: t('shell.showcase.sample.quietStart'),
    closeLabel: t('shell.showcase.sample.close'),
    locale,
    onChange: noop,
  };
  return (
    <Board name="timeSelect">
      <State label="filled">
        <TimeSelect {...shared} value="21:30" />
      </State>
      <State label="disabled">
        <TimeSelect {...shared} value="07:00" disabled />
      </State>
    </Board>
  );
}
