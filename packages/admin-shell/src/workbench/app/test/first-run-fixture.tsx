import type { StudioState } from '@buffcore/contracts/workbench';
import { createRoot } from 'react-dom/client';
import { DataList } from '../../../components/DataList.tsx';
import { StudioRoot } from '../mount.tsx';

// A host's wide report exercises the existing scrolling table alongside the real step.
const report = {
  id: 'report',
  draw: (state: StudioState) =>
    state.runs['version:C-001'] ? (
      <div style={{ maxInlineSize: 'calc(var(--space-6) * 12)', minInlineSize: 0 }}>
        <DataList
          label="Snapshot report"
          narrow="scroll"
          cols={Array.from({ length: 8 }, (_, i) => ({ k: `Check ${i + 1}` }))}
          rows={[{ id: 'report', cells: Array.from({ length: 8 }, () => ({ v: 'Passed' })) }]}
        />
      </div>
    ) : null,
};

const element = document.getElementById('root');
if (!element) throw new Error('Missing fixture root');
createRoot(element).render(<StudioRoot token="test" parts={{ 'approve:prototype': [report] }} />);
