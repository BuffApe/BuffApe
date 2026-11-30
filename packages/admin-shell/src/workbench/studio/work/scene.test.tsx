import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { studioWorkScenes } from '../../../../../../apps/playground/prototype/studio-work.ts';
import { StudioWork } from '../../../../../../apps/playground/prototype/studio-work-view.tsx';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';

function draw(look: string) {
  const scene = studioWorkScenes.find(({ key }) => key === `studio-work-scale-${look}`);
  if (!scene) throw new Error('Work scene missing');
  return render(
    <LoopLocale>
      <StudioWork {...scene.props} />
    </LoopLocale>,
  );
}

it('uses the approved scene frame with Build highlighted and the quiet composer', () => {
  draw('default');
  const rail = within(screen.getByRole('navigation', { name: 'The loop' }));
  expect(rail.getByRole('button', { name: 'Build' }).getAttribute('aria-current')).toBe('step');
  expect(screen.queryByRole('button', { name: 'Development level' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Help' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Send' }).style.background).toBe('var(--surface-page)');
});

it('uses the approved fixture’s fourteen current changes and their next steps', () => {
  draw('group-expanded');
  expect(screen.getByRole('button', { name: 'Search and drafts 3 of 14 done' })).toBeTruthy();
  expect(screen.getAllByRole('article')).toHaveLength(14);
  expect(screen.getByText('Choose the saving message')).toBeTruthy();
  expect(screen.getByText('Checking highlighted matches')).toBeTruthy();
  expect(screen.getByText('Keep two drafts open separately')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Account basics 5 done' })).toBeTruthy();
});

it('keeps the approved eight journey groups', () => {
  draw('journey');
  expect(
    screen
      .getAllByRole('button')
      .filter(
        (button) =>
          button.getAttribute('aria-expanded') !== null &&
          button.textContent?.trim().endsWith('changes'),
      ),
  ).toHaveLength(8);
  expect(screen.getByRole('button', { name: 'Keep a draft offline 14 changes' })).toBeTruthy();
});
