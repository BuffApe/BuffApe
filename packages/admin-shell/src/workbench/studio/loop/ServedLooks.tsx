// The Brand step with looks of the product's own: the cards are the looks (not the starters), a
// pick is one of them, and approval names the starter the picked look extends.
import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import type { LooksProgress } from '../../app/brand-looks.ts';
import { newChatFor } from '../../app/chat.ts';
import { briefProps } from '../../app/loop.ts';
import { LooksAbove } from './BrandLooks.tsx';
import type { BrandPageProps, BrandSample } from './BrandPage.tsx';
import { Path } from './parts.tsx';

export function looksPage(
  state: StudioState,
  progress: LooksProgress,
  picked: string | undefined,
  t: T,
  onStep?: (body: NewChat, text: string) => void,
) {
  const looks = state.plan?.looks ?? [];
  const has = (id?: string) => !!id && looks.some((look) => look.id === id);
  const themeKey = state.plan?.themeKey;
  // The person's pick, else the look the product's theme already is.
  const id = has(picked) ? picked : has(themeKey) ? themeKey : undefined;
  const sample = briefProps(state);
  const product = state.product.name;
  const agent = sample.product.agent.name;
  const working = progress.stage === 'working';
  const brand: BrandSample = {
    product: sample.product,
    directions: progress.looks,
    brandPick: { id: id ?? '', why: '' },
    icon: { name: product, color: progress.looks.find((look) => look.id === id)?.colors[0]?.value },
    proto: { scenes: { app: '' } },
  };
  const sub = working
    ? t('studio.looks.sub.working', { agent, product })
    : progress.gaps === 'none'
      ? t('studio.looks.sub.offline')
      : t('studio.looks.sub.ready', { count: progress.products.length, product });
  const page: BrandPageProps['looks'] = {
    title: working ? t('studio.looks.title.working') : t('studio.looks.title.ready', { product }),
    sub:
      working || progress.gaps === 'none' ? (
        sub
      ) : (
        <>
          {sub} {t('studio.looks.learned', { agent })} <Path>design/references.md</Path>
        </>
      ),
    above: (
      <LooksAbove
        progress={progress}
        product={product}
        agent={agent}
        onAgain={onStep && (() => onStep(newChatFor('brand'), t('studio.looks.againRequest')))}
      />
    ),
    hidden: working && !progress.looks.length,
  };
  return {
    brand,
    applied: !!id && id === themeKey,
    page,
    base: (look: string) => looks.find((item) => item.id === look)?.base ?? look,
  };
}
