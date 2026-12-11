// A fresh product: one question, "What are we building?". The idea is the only thing required; the
// name and how involved the person wants to be are two chips that open in place. Phone apps, the app
// icon and where the code lives can wait: Setup and Brand have them. Files the person already has
// are a quiet second option (start-files/): once some are in, the idea is optional.
import { useT } from '@buffcore/i18n/react';
import { useEffect, useState } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText } from '../../../components/styles.ts';
import { TextArea } from '../../../components/TextArea.tsx';
import { TextField } from '../../../components/TextField.tsx';
import { PHONE_BELOW, useNarrow } from '../../../use-narrow.ts';
import type { LevelChoice } from '../../app/level-choice.tsx';
import { LevelChoices } from '../frame/LevelChoices.tsx';
import { Place } from '../frame/Place.tsx';
import type { Level } from '../types.ts';
import { Path, row } from './parts.tsx';
import { useDragFiles } from './start-files/drag.ts';
import { AttachFiles, DropTarget, FileList } from './start-files/StartFiles.tsx';
import { StartRefusals } from './start-files/StartRefusals.tsx';
import type { StartFilesView } from './start-files/types.ts';

export interface StartPageProps {
  /** The product's name as `ape create` made it. */
  name: string;
  level?: Level;
  /** Saved facts for the involvement choice; without them the level alone is shown as saved. */
  levelChoice?: LevelChoice;
  onLevel?: (level: Level) => void;
  /** The default agent's name, as the top bar names it, for the level's rows. */
  agentName?: string;
  /** The idea typed so far and the chip open at the start (a scene or a test). */
  idea?: string;
  open?: 'name' | 'level';
  /** The name goes only when the person changed it. A returned promise keeps the button busy. */
  onStart?: (idea: string, name?: string) => unknown;
  /** Files for plan/sources/; unset, the page is the idea alone. */
  files?: StartFilesView;
}

export function StartPage(props: StartPageProps) {
  const t = useT();
  const [idea, setIdea] = useState(props.idea ?? '');
  const [name, setName] = useState(props.name);
  const [open, setOpen] = useState(props.open);
  const written = idea.trim();
  const { files } = props;
  const hasFiles = !!files?.files.length;
  const ready = !!written || hasFiles;
  const phone = useNarrow(PHONE_BELOW);
  const dragging = useDragFiles(files?.onDrop);
  // A host's idea arrives after the page opens; it fills the box only while nothing is typed.
  useEffect(() => {
    if (props.idea) setIdea((typed) => typed || (props.idea as string));
  }, [props.idea]);
  const shown = name.trim() || props.name;
  const toggle = (chip: 'name' | 'level') => setOpen(open === chip ? undefined : chip);
  const start = () => {
    if (!ready) return;
    const changed = name.trim() && name.trim() !== props.name ? name.trim() : undefined;
    return props.onStart?.(written || t('studio.files.fromFiles'), changed);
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
      {files?.came && <Banner tone="info">{t('studio.files.host')}</Banner>}
      {dragging && <DropTarget />}
      <Panel>
        <TextArea
          label={t('studio.start.idea')}
          value={idea}
          onChange={setIdea}
          rows={hasFiles && phone ? 3 : 6}
          required={!hasFiles}
          help={
            hasFiles ? (
              t('studio.files.ideaOptional')
            ) : (
              <span>
                {t('studio.start.ideaHelp')} <Path>plan/brief.md</Path>
              </span>
            )
          }
        />
        {files &&
          (hasFiles ? (
            <FileList view={files} />
          ) : (
            <AttachFiles onPick={files.onPick} label={t('studio.files.add')} />
          ))}
        {files && <StartRefusals view={files} />}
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
        {open === 'level' && (
          <LevelChoices store={choice} onLevel={props.onLevel} agent={props.agentName} />
        )}
        <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
          {t('studio.start.later')}
        </p>
        <div style={{ ...row, justifyContent: 'flex-end' }}>
          {!ready && (
            <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
              {t(files ? 'studio.files.needed' : 'studio.start.ideaNeeded')}
            </span>
          )}
          <Button
            icon="sparkles"
            disabled={!ready || files?.busy || !props.onStart}
            onClick={start}
          >
            {t('studio.start.go')}
          </Button>
        </div>
      </Panel>
    </Page>
  );
}
