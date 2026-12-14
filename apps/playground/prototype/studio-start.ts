// The studio's start page, Where it runs, the app icon and Not this project: drawn scenes with
// sample data (nothing wired). The owner approves the look from the snapshot of the commit.

import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { studioSample } from './studio-sample.ts';
import { studioDirections } from './studio-sample-brand.ts';
import type { StudioStartProps } from './studio-start-view.tsx';

const brand = studioDirections.directions.find(
  (direction) => direction.id === studioSample.brandPick.id,
)?.colors[0]?.value;
const name = 'Notes';
const domain = 'quietnotes.org';
const id = 'org.quietnotes.notes';
const off = { on: false };
const real = { on: true, id };
const where = { name, domain, platforms: { ios: off, android: off } };

/** A drawn stand-in for an uploaded 1024 px icon: the same letter, a different look. */
const uploaded = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#1d3557"/><circle cx="64" cy="64" r="34" fill="#f1faee"/><rect x="52" y="44" width="24" height="40" rx="4" fill="#1d3557"/></svg>',
)}`;
const icon = { name, color: brand, onAskIcon: () => {}, onUpload: () => {} };

const long =
  'No feature that sends a note to anyone outside the household: not a share link, not an export to a social network, not a public page, however much people ask for it later.';

const scenes: readonly [string, string, Omit<StudioStartProps, 'sample'>, boolean?][] = [
  ['start', 'Start: one question', { page: 'start' }, true],
  ['start-name', 'Start: the name chip open', { page: 'start', start: { open: 'name' } }],
  ['start-level', 'Start: involvement open', { page: 'start', start: { open: 'level' } }],
  ['where-off', 'Where it runs: all off', { page: 'setup', where }],
  [
    'where-sheet',
    'Where it runs: iOS sheet with the warning',
    { page: 'setup', where: { ...where, open: { platform: 'ios', mode: 'on' } } },
    true,
  ],
  [
    'where-sheet-hint',
    'Where it runs: iOS sheet, no domain yet',
    {
      page: 'setup',
      where: { ...where, domain: undefined, open: { platform: 'ios', mode: 'on' } },
    },
  ],
  [
    'where-ios',
    'Where it runs: iOS on',
    { page: 'setup', where: { ...where, platforms: { ios: real, android: off } } },
  ],
  [
    'where-both',
    'Where it runs: iOS and Android on',
    { page: 'setup', where: { ...where, platforms: { ios: real, android: real } } },
  ],
  [
    'where-turn-off',
    'Where it runs: turning iOS off',
    {
      page: 'setup',
      where: {
        ...where,
        platforms: { ios: real, android: off },
        open: { platform: 'ios', mode: 'off' },
      },
    },
  ],
  [
    'where-refused',
    'Where it runs: the runner refused',
    {
      page: 'setup',
      where: {
        ...where,
        platforms: { ios: real, android: off },
        refusal: {
          platform: 'android',
          text: `The app already holds the store ID ${id}, and it cannot change after a store release.`,
        },
      },
    },
  ],
  ['icon-placeholder', 'Release: the placeholder icon', { page: 'release', icon }],
  [
    'icon-uploaded',
    'Release: an uploaded icon',
    { page: 'release', icon: { ...icon, src: uploaded } },
  ],
  [
    'icon-refused',
    'Release: an upload refused',
    {
      page: 'release',
      icon: {
        ...icon,
        refused: 'The icon must be exactly 1024 by 1024 pixels; this one is 512 by 512.',
      },
    },
  ],
  ['not-empty', 'Brief: Not this project, empty', { page: 'brief', notThis: { lines: [] } }],
  [
    'not-filled',
    'Brief: Not this project, three lines',
    {
      page: 'brief',
      notThis: {
        lines: [
          'No ads, ever.',
          'No account needed to write a note.',
          'Nothing that reads a note aloud.',
        ],
      },
    },
  ],
  [
    'not-long',
    'Brief: Not this project, a long line',
    { page: 'brief', notThis: { lines: [long] } },
  ],
  [
    'not-adding',
    'Brief: Not this project, adding a line',
    {
      page: 'brief',
      notThis: { lines: ['No ads, ever.'], typing: 'No notes shared outside the household' },
    },
  ],
];

export const studioStartScenes: SceneInput<{ admin: typeof admin }>[] = scenes.flatMap(
  ([key, title, props, phone]) =>
    [false, ...(phone ? [true] : [])].map((narrow) => ({
      key: `studio-start-${key}${narrow ? '-phone' : ''}`,
      title: `Start · ${title}${narrow ? ' · phone' : ''}`,
      group: 'Workbench studio',
      surface: 'admin' as const,
      view: 'StudioStart',
      ...(narrow ? { frame: 'phone' as const } : {}),
      props: { ...props, sample: studioSample },
    })),
);
