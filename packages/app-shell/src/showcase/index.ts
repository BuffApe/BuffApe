/**
 * `@buffcore/app-shell/showcase`: the design system's showcase of `@buffcore/ui`, one view per
 * component with every state side by side (THEMING_AND_UI.md). A product lists them in its app's
 * `src/prototype/views.ts` and names one scene each in `design/showcase.ts`, so the snapshot
 * checks every component in its theme, every mode and every language. Development only, like
 * the rest of the prototype.
 */
export {
  BannerShowcase,
  ButtonShowcase,
  ChipShowcase,
  IconShowcase,
  SwitchShowcase,
  TextShowcase,
} from './controls.tsx';
export {
  DeviceCodeShowcase,
  NotificationListShowcase,
  PinPadShowcase,
  ProfileGateShowcase,
  ProfilePickerShowcase,
} from './devices.tsx';
export {
  BigChoiceShowcase,
  OptionListShowcase,
  SettingRowShowcase,
  StepPathShowcase,
  TextFieldShowcase,
  TimeSelectShowcase,
} from './fields.tsx';
export { FrameOptionsShowcase } from './frame-options.tsx';
export { FrameShowcase, SheetShowcase } from './frames.tsx';
export {
  TextFieldPillShowcase,
  TextFieldQuietShowcase,
  TextTabularShowcase,
} from './text-options.tsx';
