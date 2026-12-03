// The studio's strings, in English and Spanish: the frame's, the loop's pages', and (later) the
// product's places'. One catalog, registered once beside the workbench's.
import { workbenchApprovalCopy } from '@buffcore/contracts/workbench';
import { type Catalog, mergeCatalogs } from '@buffcore/i18n';
import compEn from './comp.en.ts';
import compEs from './comp.es.ts';
import drawnEn from './drawn.en.ts';
import drawnEs from './drawn.es.json' with { type: 'json' };
import frameEn from './frame.en.ts';
import frameEs from './frame.es.json' with { type: 'json' };
import freshEn from './fresh.en.ts';
import freshEs from './fresh.es.json' with { type: 'json' };
import laterEn from './later.en.ts';
import laterEs from './later.es.json' with { type: 'json' };
import levelsEn from './levels.en.ts';
import levelsEs from './levels.es.json' with { type: 'json' };
import loopEn from './loop.en.ts';
import loopEs from './loop.es.json' with { type: 'json' };
import marksEn from './marks.en.ts';
import marksEs from './marks.es.json' with { type: 'json' };
import prototypeEn from './prototype.en.ts';
import prototypeEs from './prototype.es.json' with { type: 'json' };
import questionsEn from './questions.en.ts';
import questionsEs from './questions.es.json' with { type: 'json' };
import releaseEn from './release.en.ts';
import releaseEs from './release.es.json' with { type: 'json' };
import saveEn from './save.en.ts';
import saveEs from './save.es.json' with { type: 'json' };
import simpleEn from './simple.en.ts';
import simpleEs from './simple.es.json' with { type: 'json' };
import snapshotEn from './snapshot.en.ts';
import snapshotEs from './snapshot.es.json' with { type: 'json' };
import startEn from './start.en.ts';
import startEs from './start.es.json' with { type: 'json' };
import structureEn from './structure.en.ts';
import structureEs from './structure.es.ts';
import workEn from './work.en.ts';
import workEs from './work.es.json' with { type: 'json' };
import workspaceEn from './workspace.en.ts';
import workspaceEs from './workspace.es.json' with { type: 'json' };

const merged = mergeCatalogs([
  workbenchApprovalCopy,
  { en: structureEn, es: structureEs },
  { en: compEn, es: compEs },
  { en: prototypeEn, es: prototypeEs },
  { en: simpleEn, es: simpleEs },
  { en: releaseEn, es: releaseEs },
  { en: questionsEn, es: questionsEs },
  { en: saveEn, es: saveEs },
  { en: drawnEn, es: drawnEs },
  { en: frameEn, es: frameEs },
  { en: freshEn, es: freshEs },
  { en: levelsEn, es: levelsEs },
  { en: loopEn, es: loopEs },
  { en: marksEn, es: marksEs },
  { en: startEn, es: startEs },
  { en: laterEn, es: laterEs },
  { en: snapshotEn, es: snapshotEs },
  { en: workEn, es: workEs },
  { en: workspaceEn, es: workspaceEs },
]);

export const studioCatalog: Catalog = { ...merged, en: merged.en ?? frameEn };
