import { expect, it } from 'vitest';
import { milestoneKeyOfHeader } from './commands/prototype/milestone-key.ts';
import {
  changeMilestone,
  MilestoneVersionRefusal,
  type PlanSource,
} from './commands/prototype/milestone-membership.ts';
import { headers, headerText } from './test/milestone-refusal-fixture.ts';

function membershipDeclares(text: string): boolean {
  const source: PlanSource = {
    preload: () => {},
    files: () => ['plan/changes/C-001-notes.md'],
    read: () => text,
  };
  try {
    return changeMilestone(source, 'C-001') !== undefined;
  } catch (error) {
    if (error instanceof MilestoneVersionRefusal) return true;
    throw error;
  }
}

it.each(headers)('membership and approval refusal agree: %s', (_label, field, refused) => {
  const text = headerText(field);
  expect(membershipDeclares(text)).toBe(refused);
  expect(milestoneKeyOfHeader(text)).toBe(membershipDeclares(text));
});

it.each([
  '---\nmilestone: First\ntouches: [\n---\n',
  '---\nmilestone: First\nmilestone: Tidy\n---\n',
  '---\n- milestone: M-001\n---\n',
  'No front matter',
])('keeps non-key or unreadable legacy headers unchanged: %s', (text) => {
  expect(membershipDeclares(text)).toBe(false);
  expect(milestoneKeyOfHeader(text)).toBe(false);
});
