import { expect, it } from 'vitest';
import levelsEn from '../../../../packages/admin-shell/src/workbench/studio/i18n/levels.en.ts';
import levelsEs from '../../../../packages/admin-shell/src/workbench/studio/i18n/levels.es.json' with {
  type: 'json',
};
import en from '../../../../packages/admin-shell/src/workbench/studio/i18n/loop.en.ts';
import es from '../../../../packages/admin-shell/src/workbench/studio/i18n/loop.es.json' with {
  type: 'json',
};
import drawnEn from '../../prototype/0811/fu36d/words.en.ts';
import drawnEs from '../../prototype/0811/fu36d/words.es.ts';

// Approved D2 copy, with PA1's level-aware approval wording.
const approved = [
  ['studio.loop.design.approvedBy', 'Approved by {name}', 'Aprobada por {name}'],
  [
    'studio.loop.design.approvedLine',
    '{when} · {direction} · commit {commit}',
    '{when} · {direction} · commit {commit}',
  ],
  [
    'studio.loop.design.why.brand',
    '{approver, select, auto {Waits for Autopilot or a person to approve the brand} you {Waits for your approval of the brand} other {Waits for brand approval}}',
    '{approver, select, auto {Espera a que Autopilot o una persona apruebe la marca} you {Espera tu aprobación de la marca} other {Espera la aprobación de la marca}}',
  ],
  [
    'studio.loop.planning.why.brand',
    'Waits for brand approval',
    'Espera la aprobación de la marca',
  ],
  [
    'studio.loop.fs.sealPrototype',
    '{level, select, auto {Prototype: Autopilot can approve this} unknown {Prototype: approval is recorded here} other {Prototype: you approve}}',
    '{level, select, auto {Prototipo: Autopilot puede aprobar esto} unknown {Prototipo: la aprobación se registra aquí} other {Prototipo: tú apruebas}}',
  ],
  ['studio.loop.brand.refined', 'Refined from your notes.', 'Afinada con tus notas.'],
  [
    'studio.loop.proto.draftHelp',
    'Each comment makes a draft. The recorded approval names the version to build.',
    'Cada comentario hace un borrador. La aprobación registrada indica la versión que se construirá.',
  ],
  ['studio.loop.design.why.version', 'Record a version first', 'Registra antes una versión'],
  [
    'studio.loop.design.save.first',
    'Saves {count, plural, one {# file} other {# files}} first',
    'Guarda antes {count, plural, one {# archivo} other {# archivos}}',
  ],
  ['studio.loop.design.why.approved', 'Approved', 'Aprobada'],
  ['studio.loop.planning.why.save', 'Save this step first', 'Guarda antes este paso'],
  ['studio.loop.planning.journeys.write', 'Write the journeys', 'Escribe los recorridos'],
] as const;

it.each(approved)('%s preserves the approved English and Spanish', (key, english, spanish) => {
  expect(en[key]).toBe(english);
  expect(es[key]).toBe(spanish);
});

const levels = [
  [
    'studio.level.agentSeal',
    'fu36.agentSeal',
    'Autopilot can approve this',
    'Autopilot puede aprobar esto',
  ],
  ['studio.level.youSeal', 'fu36.personSeal', 'You approve', 'Tú apruebas'],
  [
    'studio.level.downgrade',
    'fu36.downgrade',
    'When you choose less autonomy, it takes effect immediately, even if saving fails. The earlier saved level stays in history until the choice is committed.',
    'Cuando eliges menos autonomía, se aplica de inmediato, aunque falle el guardado. El nivel anterior permanece en el historial hasta registrar la elección.',
  ],
] as const;

it.each(levels)('%s matches the drawn English and Spanish', (key, drawnKey, english, spanish) => {
  expect(levelsEn[key]).toBe(english);
  expect(levelsEs[key]).toBe(spanish);
  expect(drawnEn[drawnKey]).toBe(english);
  expect(drawnEs[drawnKey]).toBe(spanish);
});
