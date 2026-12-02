import { useT } from '@buffcore/i18n/react';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import type { StructurePageProps, StructurePlan } from './StructurePage.tsx';

export function StructureFile({
  structure,
  problem,
}: Pick<StructurePageProps, 'structure' | 'problem'>) {
  const t = useT();
  return (
    <Panel title={t('studio.structure.file')}>
      <code translate="no" style={monoText}>
        plan/structure.md
      </code>
      <p style={{ margin: 0 }}>{t('studio.structure.fileHelp')}</p>
      {structure?.rows.length ? (
        <StructurePreview structure={structure} />
      ) : (
        <p style={{ margin: 0 }}>
          {t(problem ? 'studio.structure.invalid' : 'studio.structure.empty')}
        </p>
      )}
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.structure.boundary')}</p>
    </Panel>
  );
}

function StructurePreview({ structure }: { structure: StructurePlan }) {
  const t = useT();
  return (
    <>
      <div style={{ overflowX: 'auto', maxInlineSize: '100%' }}>
        <table
          style={{
            ...bodyText,
            borderCollapse: 'collapse',
            inlineSize: '100%',
            // Words stay whole; a cell too long for a phone scrolls inside the table's own frame.
            overflowWrap: 'break-word',
          }}
        >
          <caption style={{ textAlign: 'start', paddingBlockEnd: 'var(--space-2)' }}>
            {t('studio.structure.order')}
          </caption>
          <thead>
            <tr>
              {['section', 'screen', 'who', 'place', 'main'].map((key) => (
                <th key={key} scope="col" style={{ textAlign: 'start', padding: 'var(--space-2)' }}>
                  {t(`studio.structure.column.${key}`)}
                </th>
              ))}
            </tr>
          </thead>
          <StructureRows rows={structure.rows} />
        </table>
      </div>
      {structure.notes.map((note) => (
        <p key={note} style={{ margin: 0 }}>
          {note}
        </p>
      ))}
    </>
  );
}

function StructureRows({ rows }: { rows: StructurePlan['rows'] }) {
  const t = useT();
  return (
    <tbody>
      {rows.map((row) => (
        <tr key={JSON.stringify([row.section, row.who, row.place])}>
          {[
            row.section,
            row.planned ? (
              <>
                {row.screen}
                <span style={{ ...captionText, display: 'block' }}>
                  {t('studio.structure.planned', { change: row.planned })}
                </span>
              </>
            ) : (
              row.screen
            ),
            row.who,
            row.place,
            t(row.main ? 'studio.structure.yes' : 'studio.structure.no'),
          ].map((value, index) => (
            <td
              key={['section', 'screen', 'who', 'place', 'main'][index]}
              translate={index === 1 ? 'no' : undefined}
              style={{
                padding: 'var(--space-2)',
                borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
              }}
            >
              {value}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}
