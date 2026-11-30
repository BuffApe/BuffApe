import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { AgentMarkdown } from './AgentMarkdown.tsx';
import { Composer } from './Composer.tsx';

export interface AgentPanelPreviewProps {
  look: 'markdown' | 'unready' | 'failure';
  text: string;
  detail?: string;
  takeover: string;
  onAgents?: () => void;
}

/** Drawn only: no served container supplies this view until its look is approved. */
export function AgentPanelPreview(props: AgentPanelPreviewProps) {
  const t = useT();
  const { look, text, detail, takeover } = props;
  return (
    <aside
      aria-label={t('studio.frame.panel.title')}
      style={{
        display: 'grid',
        gridTemplateRows: 'auto minmax(0, 1fr) auto',
        minHeight: 0,
        background: 'var(--surface-sunken)',
        borderInlineStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <Panel title={<span translate="no">Claude Code</span>}>
        <span style={captionText}>
          {t('studio.frame.panel.where', { where: t('studio.frame.rail.computerShort') })}
        </span>
      </Panel>
      <div style={{ padding: 'var(--space-4)', overflow: 'auto', minHeight: 0 }}>
        {look === 'markdown' && <AgentMarkdown text={text} />}
        {look === 'unready' && <p style={{ ...monoText, margin: 0 }}>{takeover}</p>}
        {look === 'failure' && <Failure text={text} detail={detail} />}
      </div>
      <div>
        {look === 'unready' && <Unready onAgents={props.onAgents} />}
        <Composer
          agent={{ name: 'Claude Code', about: t('studio.frame.page.prototype'), messages: [] }}
        />
      </div>
    </aside>
  );
}

function Unready({ onAgents }: Pick<AgentPanelPreviewProps, 'onAgents'>) {
  const t = useT();
  return (
    <div style={{ padding: 'var(--space-3) var(--space-4)' }}>
      <Banner tone="attention">
        <p style={{ margin: 0 }}>{t('studio.drawn.agentNotReady', { agent: 'Claude Code' })}</p>
        <Button variant="ghost" size="sm" onClick={onAgents}>
          {t('studio.frame.page.agents')}
        </Button>
      </Banner>
    </div>
  );
}

function Failure({ text, detail }: Pick<AgentPanelPreviewProps, 'text' | 'detail'>) {
  const t = useT();
  return (
    <Panel>
      <p style={{ ...bodyText, margin: 0 }}>{text}</p>
      <details>
        <summary style={{ ...bodyText, cursor: 'pointer' }}>
          {t('studio.drawn.failureDetails')}
        </summary>
        <pre
          translate="no"
          style={{ ...monoText, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        >
          {detail}
        </pre>
      </details>
    </Panel>
  );
}
