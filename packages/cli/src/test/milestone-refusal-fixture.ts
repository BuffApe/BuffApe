import { brief, put } from './milestone-fixture.ts';

export const message = 'milestone versions arrive with AP1.2';
type HeaderCase = [label: string, field: string | undefined, refused: boolean, problem?: string];
export const headers: HeaderCase[] = [
  ['First', 'milestone: First', false],
  ['Tidy', 'milestone: Tidy', false],
  ['M1', 'milestone: M1', false],
  ['sentence', 'milestone: Customers can text the shop', false],
  ['quoted legacy', 'milestone: "First"', false],
  ['absent', undefined, false, 'milestone'],
  ['empty', 'milestone: ""', false, 'milestone'],
  ['null', 'milestone:', false, 'milestone'],
  ['number', 'milestone: 42', false, 'milestone'],
  ['milestone', 'milestone: milestone', false],
  ['M-001', 'milestone: M-001', true],
  ['m-001', 'milestone: m-001', true],
  [' M-001', 'milestone: " M-001"', true],
  ['quoted key', 'milestone: "M-001"', true],
  ['M-1', 'milestone: M-1', true],
  ['M-0001', 'milestone: M-0001', true],
  ['M-001, M-002', 'milestone: M-001, M-002', true],
  ['aliased value', 'title: &key M-001\nmilestone: *key', true],
  ['anchored value', 'milestone: &key M-001', true],
  ['aliased key', 'title: &key milestone\n*key : M-001', true],
  ['duplicate key first', 'milestone: M-001\nmilestone: First', true],
  ['duplicate key last', 'milestone: First\nmilestone: M-001', true],
];

export function headerText(field: string | undefined): string {
  return brief()
    .replace(/^title:.*\n/m, field?.startsWith('title:') ? '' : '$&')
    .replace(/^milestone:.*\n/m, field === undefined ? '' : `${field}\n`)
    .replace('doneWhen: [pnpm test]', 'doneWhen: [node --eval 0]');
}
export function header(root: string, field: string | undefined) {
  put(root, 'plan/changes/C-001-notes.md', headerText(field));
}
