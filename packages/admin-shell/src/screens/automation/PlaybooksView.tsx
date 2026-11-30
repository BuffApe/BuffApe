// Automation › Playbooks: the product's Markdown playbooks, which say how each task is done. Drafts
// cite their rules, and MCP clients get each as a prompt. Read-only: a playbook changes in the
// product's code. Views: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Markdown } from '../../components/Markdown.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import type { PlaybookDetail, PlaybookRow } from './types.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const mono = { ...monoText, color: 'var(--text-muted)' } as const;

export interface PlaybooksViewProps {
  playbooks: readonly PlaybookRow[];
  onOpen: (playbook: PlaybookRow) => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

export function PlaybooksView({ playbooks, onOpen, state }: PlaybooksViewProps) {
  const t = useT();
  return (
    <Page audit={false} title={t('admin.rail.playbooks')} sub={t('admin.automation.playbooks.sub')}>
      {state ?? (
        <DataList
          label={t('admin.rail.playbooks')}
          cols={[
            { k: t('admin.automation.playbooks.cols.playbook'), w: 'minmax(0,2fr)' },
            { k: t('admin.automation.playbooks.cols.prompt'), w: 'minmax(0,1fr)' },
          ]}
          rows={playbooks.map((p) => ({
            id: p.key,
            cells: [
              { v: p.title, el: <span style={{ color: 'var(--text-strong)' }}>{p.title}</span> },
              {
                v: p.key,
                el: (
                  <span translate="no" style={mono}>
                    {p.key}
                  </span>
                ),
              },
            ],
          }))}
          onRow={(row) => {
            const p = playbooks.find((x) => x.key === row.id);
            if (p) onOpen(p);
          }}
          empty={t('admin.automation.playbooks.empty')}
        />
      )}
    </Page>
  );
}

export interface PlaybookViewProps {
  playbook: PlaybookDetail;
  onBack: () => void;
}

export function PlaybookView({ playbook, onBack }: PlaybookViewProps) {
  const t = useT();
  return (
    <Page
      audit={false}
      title={playbook.title}
      sub={t('admin.automation.playbooks.readOnly')}
      actions={
        <Button variant="ghost" icon="arrow-left" onClick={onBack}>
          {t('admin.automation.playbooks.back')}
        </Button>
      }
    >
      <span style={caption}>{t('admin.automation.playbooks.prompt', { key: playbook.key })}</span>
      <Panel>
        <Markdown source={playbook.body} />
      </Panel>
    </Page>
  );
}
