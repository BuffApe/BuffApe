/**
 * `@buffcore/admin-shell`: the admin console every BuffCore product starts from. Compose it with
 * `createAdmin`, register product sections, and build screens from these components.
 */
export { type AdminOptions, createAdmin } from './admin.tsx';
export {
  type AdminContextValue,
  type ContentKindEditProps,
  type ContentKindRenderProps,
  type ContentKindView,
  type InboxKindView,
  type InboxPanelProps,
  type Mode,
  type OverviewPanel,
  type PeopleTab,
  type PeopleTabs,
  type ProductInfo,
  useAdmin,
} from './admin-context.ts';
export { ActionBar } from './components/ActionBar.tsx';
export { AdminFrame, TopBar } from './components/AdminFrame.tsx';
export { AuditLine } from './components/AuditLine.tsx';
export { Badge, type BadgeProps, type ServiceStatus } from './components/Badge.tsx';
export { Banner, type BannerProps } from './components/Banner.tsx';
export { Button, type ButtonProps } from './components/Button.tsx';
export { Chip } from './components/Chip.tsx';
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  type ConfirmSpec,
  useConfirm,
} from './components/ConfirmDialog.tsx';
export { CopyButton } from './components/CopyButton.tsx';
export { type DataCell, type DataColumn, DataList, type DataRow } from './components/DataList.tsx';
export { type DayBar, DayBars, type DayBarsProps } from './components/DayBars.tsx';
export { Disclosure, type DisclosureProps } from './components/Disclosure.tsx';
export { EnvBadge, type Environment } from './components/EnvBadge.tsx';
export { Icon } from './components/Icon.tsx';
export { IconButton } from './components/IconButton.tsx';
export type { IconName } from './components/icons.ts';
export { JsonView, type JsonViewProps } from './components/JsonView.tsx';
export { KV } from './components/KV.tsx';
export { Meter, type MeterProps } from './components/Meter.tsx';
export { type Metric, Metrics, type MetricsProps } from './components/Metrics.tsx';
export { Page } from './components/Page.tsx';
export { Panel } from './components/Panel.tsx';
export { PreviewFrame, type PreviewFrameProps } from './components/PreviewFrame.tsx';
export { Rail } from './components/Rail.tsx';
export { Select } from './components/Select.tsx';
export { SettingRow } from './components/SettingRow.tsx';
export { Sheet } from './components/Sheet.tsx';
export { type SparkBar, SparkBars, type SparkBarsProps } from './components/SparkBars.tsx';
export { Switch } from './components/Switch.tsx';
export {
  describeError,
  EmptyState,
  ErrorState,
  Loading,
  useDescribeError,
} from './components/states.tsx';
export { Tabs } from './components/Tabs.tsx';
export { TextArea, type TextAreaProps } from './components/TextArea.tsx';
export { TextField } from './components/TextField.tsx';
export type { Tone } from './components/tone.ts';
export {
  CONSOLE_SETTINGS_PATH,
  type ConsoleSettings,
  withConsoleSettings,
} from './console-settings.ts';
export { type AdminExtension, defineAdminExtension } from './extensions.ts';
export { useFormat, usePagedRoute, useRoleLabel } from './hooks.ts';
export { adminEnglish } from './i18n/english.ts';
export { adminLanguages } from './i18n/lang/index.ts';
export { isPrototypePage } from './prototype/page.ts';
export { type AdminScreen, type AdminSection, canUse } from './registry.ts';
export { useSearchParams } from './router.ts';
/** One AI call in full, for a product's own screens (e.g. a lesson's turn); audited as in AI › Calls. */
export { CallDetail, type CallDetailProps } from './screens/ai/CallDetail.tsx';
export type { ApprovalEvidenceProps } from './screens/approvals/types.ts';
