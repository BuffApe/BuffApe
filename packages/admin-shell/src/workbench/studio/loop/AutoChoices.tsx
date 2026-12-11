import type { AutoChoice, Viewer } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { monoText } from '../../../components/styles.ts';
import { agentLabel } from '../../app/agents.ts';
import { choiceForViewer } from '../../app/choice-person.ts';

/** Saved studio facts in, UI out. Undo is text to copy; there is no revert action. */
export function AutoChoices({
  choices,
  page,
  onChange,
  viewer,
}: {
  choices?: readonly AutoChoice[];
  page: string;
  onChange?: (choice: AutoChoice) => void;
  viewer?: Viewer;
}) {
  const t = useT();
  return (
    <>
      {choices
        ?.filter(
          (choice) =>
            !['brand', 'prototype'].includes(choice.step) &&
            (choice.step === 'merge' ? 'work' : choice.step) === page,
        )
        .map((choice) => (
          <Banner
            key={`${choice.step}:${choice.change ?? ''}`}
            tone="success"
            title={t(
              choiceForViewer(choice.by, viewer) ? 'studio.auto.chosen' : 'studio.auto.chosenFor',
              { agent: agentLabel(choice.agent), by: choice.by },
            )}
          >
            {choice.revert ? (
              <>
                <span>{t('studio.auto.undo')}</span>{' '}
                <code translate="no" style={{ ...monoText, userSelect: 'all' }}>
                  {choice.revert}
                </code>
              </>
            ) : (
              onChange && (
                <Button size="sm" variant="ghost" onClick={() => onChange(choice)}>
                  {t('studio.auto.change')}
                </Button>
              )
            )}
          </Banner>
        ))}
    </>
  );
}
