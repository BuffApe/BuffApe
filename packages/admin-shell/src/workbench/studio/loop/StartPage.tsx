// A fresh product: one question, "What are we building?". The idea is the only thing required; the
// name and how involved the person wants to be are two chips that open in place. Phone apps, the app
// icon and where the code lives can wait: Setup and Brand have them.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText } from '../../../components/styles.ts';
import { TextArea } from '../../../components/TextArea.tsx';
import { TextField } from '../../../components/TextField.tsx';
import type { LevelChoice } from '../../app/level-choice.tsx';
import { LevelChoices } from '../frame/LevelChoices.tsx';
import { Place } from '../frame/Place.tsx';
import type { Level } from '../types.ts';
import { Path, row } from './parts.tsx';

export interface StartPageProps {
  /** The product's name as `ape create` made it. */
  name: string;
  level?: Level;
  /** Saved facts for the involvement choice; without them the level alone is shown as saved. */
  levelChoice?: LevelChoice;
  onLevel?: (level: Level) => void;
  /** The idea typed so far and the chip open at the start (a scene or a test). */
  idea?: string;
  open?: 'name' | 'level';
  /** The name goes only when the person changed it. */
  onStart?: (idea: string, name?: string) => void;
}

export function StartPage(props: StartPageProps) {
  const t = useT();
  const [idea, setIdea] = useState(props.idea ?? '');
  const [name, setName] = useState(props.name);
  const [open, setOpen] = useState(props.open);
  const written = idea.trim();
  const shown = name.trim() || props.name;
  const toggle = (chip: 'name' | 'level') => setOpen(open === chip ? undefined : chip);
  const start = () => {
    if (!written) return;
    const changed = name.trim() && name.trim() !== props.name ? name.trim() : undefined;
    props.onStart?.(written, changed);
  };
  const choice: LevelChoice = props.levelChoice ?? {
    proposed: props.level,
    committed: props.level,
    effective: props.level,
    status: props.level ? 'saved' : 'unknown',
  };
  return (
    <Page
      crumbs={[t('studio.start.crumb')]}
      title={t('studio.start.title')}
      sub={t('studio.start.lead')}
    >
      <Place id="tabs:brief" />
      <Panel>
        <TextArea
          label={t('studio.start.idea')}
          value={idea}
          onChange={setIdea}
          rows={6}
          required
          help={
            <span>
              {t('studio.start.ideaHelp')} <Path>plan/brief.md</Path>
            </span>
          }
        />
        <div style={row}>
          <Button
            size="sm"
            variant={open === 'name' ? 'tonal' : 'secondary'}
            aria-expanded={open === 'name'}
            onClick={() => toggle('name')}
          >
            {t('studio.start.chip.name', { name: shown })}
          </Button>
          <Button
            size="sm"
            variant={open === 'level' ? 'tonal' : 'secondary'}
            aria-expanded={open === 'level'}
            onClick={() => toggle('level')}
          >
            {t('studio.start.chip.level', {
              level: t(props.level ? `studio.level.level.${props.level}` : 'studio.level.unknown'),
            })}
          </Button>
        </div>
        {open === 'name' && (
          <TextField
            label={t('studio.start.name')}
            value={name}
            onChange={setName}
            help={t('studio.start.nameHelp')}
          />
        )}
        {open === 'level' && <LevelChoices store={choice} onLevel={props.onLevel} />}
        <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
          {t('studio.start.later')}
        </p>
        <div style={{ ...row, justifyContent: 'flex-end' }}>
          {!written && (
            <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
              {t('studio.start.ideaNeeded')}
            </span>
          )}
          <Button icon="sparkles" disabled={!written || !props.onStart} onClick={start}>
            {t('studio.start.go')}
          </Button>
        </div>
      </Panel>
    </Page>
  );
}
