// The comp on the studio's Prototype page (0.8.43): the look on three screens beside the brand's
// references, before and after a person approves it. The screens and the one reference are neutral
// synthetic pictures (blocks, never a real product); the other two references are placeholders.
import type { SceneInput } from '@buffcore/config';
import { useT } from '@buffcore/i18n/react';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import {
  type CompScreen,
  PrototypeComp,
} from '../../../packages/admin-shell/src/workbench/studio/loop/PrototypeComp.tsx';
import type { StudioProduct } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import type * as admin from '../admin/src/prototype/views.ts';

const tap = () => {};

/** A neutral screen at 16:10: a rail, a heading bar and a few rows; grey blocks only. */
function sketch(rows: number, rail: boolean, dark: boolean): string {
  const [page, card, line, accent] = dark
    ? ['#1d2024', '#2a2e33', '#4a5058', '#6b7fa6']
    : ['#f4f5f7', '#ffffff', '#c9ced6', '#5b6f99'];
  const left = rail ? 260 : 60;
  const blocks = Array.from(
    { length: rows },
    (_, i) =>
      `<rect x="${left}" y="${150 + i * 110}" width="${1380 - left}" height="88" rx="12" fill="${card}"/>` +
      `<rect x="${left + 28}" y="${178 + i * 110}" width="${420 - i * 40}" height="16" rx="8" fill="${line}"/>`,
  ).join('');
  const side = rail
    ? `<rect x="40" y="40" width="180" height="820" rx="14" fill="${card}"/>` +
      [0, 1, 2, 3]
        .map(
          (i) =>
            `<rect x="64" y="${80 + i * 56}" width="132" height="14" rx="7" fill="${i ? line : accent}"/>`,
        )
        .join('')
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 900"><rect width="1440" height="900" fill="${page}"/>${side}<rect x="${left}" y="56" width="360" height="28" rx="14" fill="${line}"/><rect x="1180" y="48" width="200" height="44" rx="22" fill="${accent}"/>${blocks}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const reference = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#e8ecf2"/><rect x="40" y="48" width="190" height="200" rx="16" fill="#ffffff"/><circle cx="300" cy="200" r="56" fill="#c3cbd8"/></svg>',
)}`;

interface StudioCompProps {
  product: StudioProduct;
  approved: boolean;
  /** Who approved it, as the record names them (sample data). */
  approvedBy?: string;
}

/** The real comp page in the studio's frame, with synthetic pictures. */
export function StudioComp({ product, approved, approvedBy }: StudioCompProps) {
  const t = useT();
  const dark = useDarkMode();
  const screens: CompScreen[] = [
    { key: 'comp/notes', title: t('studio.comp.sample.notes'), light: sketch(5, true, dark) },
    { key: 'comp/write', title: t('studio.comp.sample.write'), light: sketch(2, true, dark) },
    {
      key: 'comp/settings',
      title: t('studio.comp.sample.settings'),
      light: sketch(3, false, dark),
    },
  ];
  return (
    <StudioFrame
      product={product}
      level="guide"
      rail={{ form: 'loop', stage: 'prototype' }}
      page="prototype"
      dark={dark}
      onGo={tap}
      onDark={tap}
      onLevel={tap}
      onPanel={tap}
      onSend={tap}
      agent={{ name: 'Codex', about: t('studio.frame.page.prototype'), messages: [] }}
    >
      <PrototypeComp
        surface="desktop"
        width={1440}
        screens={screens}
        references={[reference]}
        approved={approved}
        approvedBy={approvedBy}
        onApprove={tap}
        onClose={approved ? tap : undefined}
      />
    </StudioFrame>
  );
}

export const studioCompScenes: SceneInput<{ admin: typeof admin }>[] = [false, true].flatMap(
  (approved) =>
    [false, true].map((phone) => ({
      key: `studio-comp${approved ? '-approved' : ''}${phone ? '-phone' : ''}`,
      title: `Prototype · the look on three screens${approved ? ' · approved' : ''}${phone ? ' · phone' : ''}`,
      group: 'Workbench studio',
      surface: 'admin' as const,
      view: 'StudioComp',
      ...(phone ? { frame: 'phone' as const } : {}),
      props: {
        product: { name: 'Notes', branch: 'main', agent: { name: 'Codex', line: '' } },
        approved,
        ...(approved ? { approvedBy: 'ana@example.test' } : {}),
      },
    })),
);
