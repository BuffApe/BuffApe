// Saving a step (UX-008, BC-D42): the studio commits the step's files when the person clicks, in
// their name; the agent never commits. The bar names the files; while the step's turn still writes,
// it waits and says why. Built from the approved D2 drawing.
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, captionText, monoText, panelSurface } from '../../../components/styles.ts';
import { BesideSave, type FreshLook, freshShown } from './FreshLookPanel.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import { ReviewedSaveView } from './ReviewedSave.tsx';
import { fileList, fileSummary } from './ReviewedSaveFiles.tsx';
import { savePathLabel } from './save-path-label.ts';
import type { ReviewedSave } from './useReviewedSave.ts';

export interface StepSave {
  state: 'unsaved' | 'saved' | 'writing' | 'saving' | 'unknown';
  /** The step's files that differ from the last commit, as the repository names them. */
  files: readonly string[];
  /** A busy save can still have an unavailable file preview. */
  unlisted?: boolean;
  /** The branch the save commits on. */
  branch: string;
  /** The commit a save made. */
  commit?: string;
  /** List the files for review first; Save never commits unreviewed files. */
  reviewFirst?: boolean;
}

/** A step page's drafted states: its save, why its next waits, and its turn still writing. */
export interface StepDraft {
  progress?: 'not-started' | 'drafted' | 'saved';
  save?: StepSave;
  review?: ReviewedSave;
  onSave?: () => void;
  why?: string;
  writing?: boolean;
  error?: string;
  /** A fresh agent's findings, beside Save (and beside the saved step on Autopilot). */
  fresh?: FreshLook;
}

/** Every path in the review card's collapsed, scrolling list; the summary says what they are. */
export function FileNames({ files, summary }: { files: readonly string[]; summary?: string }) {
  const t = useT();
  return (
    <details>
      <summary style={fileSummary}>
        {summary ?? t('studio.save.proposedCount', { count: files.length })}
      </summary>
      <ul aria-label={t('studio.loop.planning.save.files')} style={fileList}>
        {files.map((file) => (
          <li key={file} translate="no" style={{ ...monoText, color: 'var(--text-body)' }}>
            {savePathLabel(file)}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function SaveStep({
  save,
  agent,
  onSave,
}: {
  save: StepSave;
  agent: string;
  onSave?: () => void;
}) {
  const t = useT();
  const unlisted = save.unlisted || save.state === 'unknown';
  if (save.state === 'saved') return <SavedStep save={save} />;
  return (
    <section
      role="status"
      style={{
        ...bodyText,
        ...panelSurface,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        gap: 'var(--space-4)',
        padding: 'var(--space-4)',
        minInlineSize: 0,
        overflowWrap: 'anywhere',
      }}
    >
      <div
        style={{
          display: 'flex',
          gap: 'var(--space-3)',
          flex: '1 1 calc(var(--space-6) * 18)',
          minInlineSize: 0,
        }}
      >
        <span aria-hidden="true" style={{ flexShrink: 0, color: 'var(--text-muted)' }}>
          <Icon name="git-branch" size="var(--icon-md)" />
        </span>
        <div style={{ display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 }}>
          <strong
            style={{
              color: 'var(--text-strong)',
              fontSize: 'var(--font-size-body)',
              lineHeight: 'var(--line-height-body)',
            }}
          >
            {save.reviewFirst
              ? t('studio.save.firstTitle')
              : unlisted
                ? t('studio.loop.planning.save.unknown')
                : t('studio.loop.planning.save.title', { count: save.files.length })}
          </strong>
          {!unlisted && <FileNames files={save.files} />}
          <p style={{ margin: 0 }}>
            {save.reviewFirst
              ? t('studio.save.firstNote', { branch: save.branch })
              : t('studio.loop.planning.save.what', { branch: save.branch })}
          </p>
        </div>
      </div>
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-1)',
          maxInlineSize: '100%',
          minInlineSize: 0,
          flex: '0 1 calc(var(--space-6) * 12)',
        }}
      >
        <ReasonButton
          size="lg"
          variant="secondary"
          style={{
            whiteSpace: 'normal',
            height: 'auto',
            minBlockSize: 'var(--control-lg)',
            minInlineSize: 'var(--control-lg)',
            maxInlineSize: '100%',
            paddingBlock: 'var(--space-2)',
            overflowWrap: 'anywhere',
          }}
          why={saveReason(save, agent, t)}
          disabled={!onSave}
          onClick={onSave}
        >
          {t('studio.loop.planning.save.button')}
        </ReasonButton>
        {unlisted && !save.reviewFirst && (
          <span style={captionText}>{t('studio.loop.planning.save.unlisted')}</span>
        )}
      </div>
    </section>
  );
}

/** The slim note while the page's own turn still writes it (UX-037, inbox 47). */
export function WritingNote({ agent }: { agent: string }) {
  const t = useT();
  return (
    <p
      role="status"
      style={{
        ...captionText,
        fontWeight: 'var(--weight-regular)',
        margin: 0,
        display: 'flex',
        gap: 'var(--space-2)',
        alignItems: 'center',
      }}
    >
      <span style={{ display: 'inline-flex', animation: 'ac-spin 900ms linear infinite' }}>
        <Icon name="loader-circle" size="var(--icon-sm)" />
      </span>
      {t('studio.loop.planning.writing.note', { agent })}
    </p>
  );
}

/** A step page's drafted notes, under its header: writing first, then the save. */
export function StepNotes({ draft, agent }: { draft: StepDraft; agent: string }) {
  const save = draft.review ? (
    <ReviewedSaveView save={draft.review} />
  ) : (
    draft.save && <SaveStep save={draft.save} agent={agent} onSave={draft.onSave} />
  );
  return (
    <>
      {draft.writing && <WritingNote agent={agent} />}
      {freshShown(draft.fresh) ? <BesideSave look={draft.fresh} save={save} /> : save}
      {draft.error && <Banner tone="error">{draft.error}</Banner>}
    </>
  );
}

function saveReason(save: StepSave, agent: string, t: T) {
  if (save.state === 'writing') return t('studio.loop.planning.save.writing', { agent });
  if (save.state === 'saving') return t('studio.loop.planning.save.saving');
  return undefined;
}

function SavedStep({ save }: { save: StepSave }) {
  const t = useT();
  return (
    <p role="status" style={{ ...captionText, margin: 0, display: 'flex', gap: 'var(--space-2)' }}>
      <Badge tone="success" icon="check">
        {t('studio.loop.brief.saved')}
      </Badge>
      <span>
        {save.commit
          ? t('studio.loop.planning.save.saved', { count: save.files.length, commit: save.commit })
          : t('studio.loop.planning.save.clean')}
      </span>
    </p>
  );
}

/** Views enforce the save gate even when a caller supplies Next too soon. */
export function nextReason(draft: StepDraft | undefined, t: T): string | undefined {
  if (draft?.why) return draft.why;
  if (draft?.writing) return t('studio.loop.planning.why.wait');
  if (draft?.save && draft.save.state !== 'saved') return t('studio.loop.planning.why.save');
  return undefined;
}
