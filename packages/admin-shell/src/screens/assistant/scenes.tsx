// Admin › Assistant for prototype scenes: the page at each stage, with a step opened for editing
// when the props say so. Exported through `@buffcore/admin-shell/prototype`.
import { AssistantView } from './AssistantView.tsx';
import { StepEditSheet } from './StepEditSheet.tsx';
import type { AssistantData } from './types.ts';

export type * from './types.ts';
export { AssistantView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface AssistantSceneProps extends AssistantData {
  /** What is typed in the box (empty page). */
  draft?: string;
  /** A step opened for editing, by ID, with its input as edited and the times to pick from. */
  editing?: {
    stepId: string;
    values?: Readonly<Record<string, string>>;
    when: string;
    whenChoices: readonly string[];
  };
}

function Editing({ data }: { data: AssistantSceneProps }) {
  const { editing } = data;
  const step = data.plan?.steps.find((s) => s.id === editing?.stepId);
  if (!editing || !step) return null;
  return (
    <StepEditSheet
      step={step}
      values={editing.values ?? {}}
      when={editing.when}
      whenChoices={editing.whenChoices}
      onValue={noop}
      onWhen={noop}
      onSave={noop}
      onRemove={noop}
      onClose={noop}
    />
  );
}

/** The Assistant page at the stage the props say. */
export function AssistantScene(props: AssistantSceneProps) {
  const { editing: _editing, ...data } = props;
  return (
    <AssistantView
      {...data}
      onAsk={noop}
      onNew={noop}
      onPlan={noop}
      onApprove={noop}
      onDiscard={noop}
      onStop={noop}
      onEdit={noop}
      onRemove={noop}
      onOpenApprovals={noop}
      onRetry={noop}
      overlay={<Editing data={props} />}
    />
  );
}
