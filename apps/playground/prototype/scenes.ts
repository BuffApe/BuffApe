// The playground's prototype: its app and admin screens as scenes with synthetic data, and a
// flow through them. See them at http://127.0.0.1:4301/prototype while `pnpm dev` runs.

import { defineScenes, type SceneInput } from '@buffcore/config';
import { autoScenes } from '../admin/src/prototype/auto-scenes.ts';
import { disclosureScenes } from '../admin/src/prototype/disclosure-scenes.ts';
import type * as admin from '../admin/src/prototype/views.ts';
import type * as app from '../app/src/prototype/views.ts';
import { showcase } from '../design/showcase.ts';
import { theme } from '../design/theme.ts';
import { fu32Flows, fu32Scenes } from './0811/fu32d/scenes.ts';
import { fu33Flows, fu33Scenes } from './0811/fu33d/scenes.ts';
import { fu34Flows, fu34Scenes } from './0811/fu34d/scenes.ts';
import { fu35Flows, fu35Scenes } from './0811/fu35d/scenes.ts';
import { fu36Flows, fu36Scenes } from './0811/fu36d/scenes.ts';
import { fu37Flows, fu37Scenes } from './0811/fu37d/scenes.ts';
import { fu38Flows, fu38Scenes } from './0811/fu38d/scenes.ts';
import { fu39Flows, fu39Scenes } from './0811/fu39d/scenes.ts';
import { fu40Flows, fu40Scenes } from './0811/fu40d/scenes.ts';
import { fu41Flows, fu41Scenes } from './0811/fu41d/scenes.ts';
import { fu42Flows, fu42Scenes } from './0811/fu42d/scenes.ts';
import { fu43Flows, fu43Scenes } from './0811/fu43d/scenes.ts';
import { fu47Flows, fu47Scenes } from './0811/fu47d/scenes.ts';
import { fu48Scenes } from './0811/fu48d/scenes.ts';
import { fu49Flows, fu49Scenes } from './0811/fu49d/scenes.ts';
import { pr1Scenes } from './0815/pr1/scenes.ts';
import { accessFlows, accessScenes } from './access.ts';
import { accountFlows, accountScenes } from './account.ts';
import { aiAndSwitchesFlows, aiAndSwitchesScenes } from './ai-and-switches.ts';
import { approvalEvidenceScenes, approvalsFlows, approvalsScenes } from './approvals.ts';
import { assistantFlows, assistantScenes } from './assistant.ts';
import { compScenes } from './comp-scenes.ts';
import { contentFlows, contentScenes } from './content.ts';
import { contentP1Scenes } from './content-p1.ts';
import { contentP2Scenes } from './content-p2.ts';
import { contentP3Scenes } from './content-p3.ts';
import { contentP4Scenes } from './content-p4.ts';
import { languages, member } from './data/member.ts';
import { accountNotes } from './data/notes.ts';
import { operatorEmail } from './data/pilot-app.ts';
import { devicesFlows, devicesScenes } from './devices.ts';
import { doorFlows, doorScenes } from './door.ts';
import { feedbackFlows, feedbackScenes } from './feedback.ts';
import { generationFlows, generationScenes } from './generation.ts';
import { languagePickerScenes } from './language-picker.ts';
import { leakScenes } from './leaks.ts';
import { notesScenes } from './notes-scenes.ts';
import { operationsFlows, operationsScenes } from './operations.ts';
import { operatorsV073Flows, operatorsV073Scenes } from './operators-v073.ts';
import { passkeysFlows, passkeysScenes } from './passkeys.ts';
import { paymentsFlows, paymentsScenes } from './payments.ts';
import { peopleV05Flows, peopleV05Scenes } from './people-v05.ts';
import { phoneWidthScenes } from './phone-width.ts';
import { pilotAppFlows, pilotAppScenes } from './pilot-app.ts';
import { pilotInboxFlows, pilotInboxScenes } from './pilot-inbox.ts';
import { rightsFlows, rightsScenes } from './rights.ts';
import { servicesFlows, servicesScenes } from './services.ts';
import { sheetScrollScenes } from './sheet-scroll.ts';
import { signUpFlows, signUpScenes } from './sign-up.ts';
import { studioAcpAgentsScenes } from './studio-acp-agents.ts';
import { studioCommunityScenes } from './studio-community.ts';
import { studioCompScenes } from './studio-comp.tsx';
import { studioDesignScenes } from './studio-design.ts';
import { studioDrawnScenes } from './studio-drawn.ts';
import { studioHostMoreScenes } from './studio-host-more.ts';
import { studioHostPartsScenes } from './studio-host-parts.ts';
import { studioHostPlacesScenes } from './studio-host-places.ts';
import { studioLaterScenes } from './studio-later.ts';
import { studioLinkScenes } from './studio-links.ts';
import { studioLoopScenes } from './studio-loop.ts';
import { studioPlanningScenes } from './studio-planning.ts';
import { studioPolishScenes } from './studio-polish.ts';
import { studioSimpleScenes } from './studio-simple.ts';
import { studioStartScenes } from './studio-start.ts';
import { studioStructureScenes } from './studio-structure.tsx';
import { studioWorkScenes } from './studio-work.ts';
import { suggestTitleFlows, suggestTitleScenes } from './suggest-title.ts';
import { waitlistFlows, waitlistScenes } from './waitlist.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const signIn = {
  step: 'password',
  email: member.email,
  password: '',
  code: '',
  onEmail: tap,
  onPassword: tap,
  onCode: tap,
  onSubmit: tap,
  onResend: tap,
  onBack: tap,
  onEmailCode: tap,
} as const;

// The 0.8.11 drawings, one array typed as scene input, so their narrow `satisfies` types don't
// combine into one union too large for TypeScript (TS2590).
const drawn0811: SceneInput<{ app: typeof app; admin: typeof admin }>[] = [
  // PR1 and the Autopilot scenes moved in here, same order, when the P1 and P2 drafts tipped TS2590.
  ...pr1Scenes,
  ...fu32Scenes,
  ...fu33Scenes,
  ...fu34Scenes,
  ...fu35Scenes,
  ...fu36Scenes,
  ...fu37Scenes,
  ...fu38Scenes,
  ...fu39Scenes,
  ...fu40Scenes,
  ...fu41Scenes,
  ...fu42Scenes,
  ...fu47Scenes,
  ...fu43Scenes,
  ...fu48Scenes,
  ...fu49Scenes,
  // Merged from main (DS14d, SH14d, E14, H14): kept in this typed array for the same reason.
  ...disclosureScenes,
  ...sheetScrollScenes,
  ...approvalEvidenceScenes,
  ...studioHostPartsScenes,
  ...studioPolishScenes,
  ...studioAcpAgentsScenes,
  ...studioHostPlacesScenes,
  ...studioHostMoreScenes,
  ...languagePickerScenes,
  // The community loop's draft C1: every studio piece before it is built.
  ...studioCommunityScenes,
  // Content's draft P1 (lane B): its admin screens before they are built.
  ...contentP1Scenes,
  // Content's draft P2 (lane C): its public pages before they are built.
  ...contentP2Scenes,
  // Content's draft P4 (lane B): its site and blog pages before they are built.
  ...contentP4Scenes,
  // Content's draft P3 (lane B): the studio's Content place before it is built.
  ...contentP3Scenes,
  ...autoScenes,
];

// Each inline scene typed on its own: beside the typed lists, a bare literal makes the scene list one
// union too large for TypeScript (TS2590) once the views pass a certain number.
const scene = (one: SceneInput<{ app: typeof app; admin: typeof admin }>) => one;
// The list itself as arguments, not an array literal: a literal's element type is the union of
// every list's scene types, which grew too large (TS2590) with the agents page.
const list = (...all: SceneInput<{ app: typeof app; admin: typeof admin }>[]) => all;

export default defineScenes<{ app: typeof app; admin: typeof admin }>({
  theme,
  scenes: list(
    ...drawn0811,
    scene({
      key: 'sign-in',
      title: 'Sign-in',
      surface: 'app',
      group: 'Notes',
      view: 'SignInView',
      props: signIn,
    }),
    // v0.7.2: the web app signed in only as staff (the console's sign-in), not as a member.
    scene({
      key: 'staff',
      title: 'Signed in as staff, not a member',
      surface: 'app',
      view: 'StaffView',
      props: { email: operatorEmail, onSignOut: tap, onConsole: tap },
    }),
    ...notesScenes,
    ...compScenes,
    scene({
      key: 'settings',
      title: 'Settings',
      surface: 'app',
      group: 'Notes',
      view: 'SettingsView',
      props: {
        languages,
        locale: 'en',
        onLocale: tap,
        mode: 'system',
        onMode: tap,
        email: member.email,
        onSignOut: tap,
        onBack: tap,
      },
    }),
    scene({
      key: 'admin-notes',
      title: 'Notes · every account',
      surface: 'admin',
      view: 'NotesView',
      props: { notes: accountNotes },
    }),
    ...contentScenes,
    ...generationScenes,
    ...aiAndSwitchesScenes,
    ...suggestTitleScenes,
    ...servicesScenes,
    ...peopleV05Scenes,
    ...accountScenes,
    ...devicesScenes,
    ...pilotInboxScenes,
    ...operationsScenes,
    ...accessScenes,
    ...rightsScenes,
    ...approvalsScenes,
    ...assistantScenes,
    ...pilotAppScenes,
    ...studioLoopScenes,
    ...studioStartScenes,
    ...studioPlanningScenes,
    ...studioStructureScenes,
    ...studioCompScenes,
    ...studioDesignScenes,
    ...studioLinkScenes,
    ...studioDrawnScenes,
    ...studioSimpleScenes,
    ...studioWorkScenes,
    ...studioLaterScenes,
    ...showcase,
    ...feedbackScenes,
    ...signUpScenes,
    ...leakScenes,
    ...waitlistScenes,
    ...paymentsScenes,
    ...operatorsV073Scenes,
    ...phoneWidthScenes,
    ...passkeysScenes,
    ...doorScenes,
  ),
  flows: [
    ...fu32Flows,
    ...fu34Flows,
    ...fu35Flows,
    ...fu36Flows,
    ...fu37Flows,
    ...fu38Flows,
    ...fu40Flows,
    ...fu41Flows,
    ...fu42Flows,
    ...fu47Flows,
    ...fu43Flows,
    ...fu49Flows,
    {
      key: 'first-note',
      title: 'Sign in and write a note',
      steps: [
        { scene: 'sign-in', caption: 'Sign in with an email and a password.' },
        {
          scene: 'first-note',
          caption: 'The welcome after sign-up: write the first note now, or later.',
        },
        { scene: 'notes-empty', caption: 'No notes yet: the page invites the first one.' },
        { scene: 'notes', caption: 'Saved notes, newest first, each with a suggested title.' },
        { scene: 'admin-notes', caption: 'Support sees every account’s notes, audited.' },
      ],
    },
    ...fu33Flows,
    ...contentFlows,
    ...generationFlows,
    ...aiAndSwitchesFlows,
    ...suggestTitleFlows,
    ...servicesFlows,
    ...peopleV05Flows,
    ...accountFlows,
    ...devicesFlows,
    ...pilotInboxFlows,
    ...operationsFlows,
    ...accessFlows,
    ...rightsFlows,
    ...approvalsFlows,
    ...assistantFlows,
    ...pilotAppFlows,
    ...feedbackFlows,
    ...signUpFlows,
    ...waitlistFlows,
    ...paymentsFlows,
    ...operatorsV073Flows,
    ...passkeysFlows,
    ...doorFlows,
    ...fu39Flows,
  ],
});
