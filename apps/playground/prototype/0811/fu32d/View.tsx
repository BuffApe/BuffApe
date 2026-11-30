import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import {
  bodyText,
  panelSurface,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { TextArea } from '../../../../../packages/admin-shell/src/components/TextArea.tsx';
import type { Question, Store } from './store.ts';

const stack: CSSProperties = { display: 'grid', gap: 'var(--space-4)', minInlineSize: 0 };
const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' };
export type ViewProps = {
  store: Store;
  onAnswer: (id: string) => void;
  onChoose: (id: string) => void;
  onDraft: (value: string) => void;
};

/** Props in, UI out. The nearby App supplies the pretend backend. */
export function QuestionsView({ store, onAnswer, onChoose, onDraft }: ViewProps) {
  const t = useT();
  return (
    <main style={{ ...stack, ...bodyText, padding: 'var(--space-5)' }}>
      <header style={stack}>
        <span>{t('fu32.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('fu32.title')}
        </h1>
        <strong>{t('fu32.level')}</strong>
        <p style={{ margin: 0 }}>{t('fu32.boundary')}</p>
      </header>
      {store.questions.length === 0 && (
        <section style={{ ...stack, ...panelSurface, padding: 'var(--space-5)' }}>
          <strong>{t('fu32.empty')}</strong>
          <p style={{ margin: 0 }}>{t('fu32.emptyHelp')}</p>
        </section>
      )}
      {store.questions.map((question) => (
        <section
          key={question.id}
          aria-labelledby={`q-${question.id}`}
          style={{ ...stack, ...panelSurface, padding: 'var(--space-5)' }}
        >
          <h2 id={`q-${question.id}`} style={{ margin: 0, fontSize: 'var(--font-size-body)' }}>
            {t(`fu32.${question.prompt}`)}
          </h2>
          <QuestionActions question={question} onAnswer={onAnswer} onChoose={onChoose} />
        </section>
      ))}
      {store.composer && (
        <section key={store.composer} style={stack} aria-label={t('fu32.answer')}>
          <strong>
            {t(`fu32.${store.questions.find((q) => q.id === store.composer)?.prompt}`)}
          </strong>
          <TextArea
            autoFocus
            label={t('fu32.composer')}
            value={store.draft}
            onChange={onDraft}
            help={t('fu32.chatHelp')}
          />
        </section>
      )}
    </main>
  );
}

function QuestionActions({
  question: q,
  onAnswer,
  onChoose,
}: {
  question: Question;
  onAnswer: ViewProps['onAnswer'];
  onChoose: ViewProps['onChoose'];
}) {
  const t = useT();
  if (q.status === 'pending') return <p role="status">{t('fu32.pending')}</p>;
  return (
    <>
      {q.status === 'failed' && <p role="alert">{t('fu32.failed')}</p>}
      {q.status === 'delegated' && (
        <div role="status" style={stack}>
          <strong>{t('fu32.result')}</strong>
          <span>{t(q.prompt === 'invite' ? 'fu32.inviteSuggestion' : 'fu32.suggestion')}</span>
        </div>
      )}
      <div style={row}>
        <Button size="lg" variant="secondary" onClick={() => onAnswer(q.id)}>
          {t(q.status === 'delegated' ? 'fu32.change' : 'fu32.answer')}
        </Button>
        {q.kind === 'choice' && q.status !== 'delegated' && (
          <Button size="lg" variant="secondary" onClick={() => onChoose(q.id)}>
            {t(q.status === 'failed' ? 'fu32.retry' : 'fu32.choose')}
          </Button>
        )}
      </div>
    </>
  );
}
