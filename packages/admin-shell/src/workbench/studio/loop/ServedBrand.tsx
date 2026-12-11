import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import type { StudioActions } from '../../app/actions.ts';
import { looksProgress } from '../../app/brand-looks.ts';
import { newChatFor } from '../../app/chat.ts';
import { choiceForViewer, missingApproval } from '../../app/choice-person.ts';
import { brandProps } from '../../app/loop.ts';
import { useIconUpload } from '../../app/useIcon.ts';
import type { AppIconCardProps } from './AppIconCard.tsx';
import { type BrandApproval, BrandChangedCard, brandFrom } from './BrandApproval.tsx';
import { BrandPage, type BrandPageProps, type BrandSample } from './BrandPage.tsx';
import { looksPage } from './ServedLooks.tsx';
import { useDesignApproval } from './useDesignApproval.ts';
import { useListOnOpen, usePlanningSave, viewerCanBuild } from './usePlanningSave.ts';

interface Props {
  state: StudioState;
  actions: StudioActions;
  onStep?: (body: NewChat, text: string) => void;
  iconSrc?: string;
}

export function ServedBrand(props: Props) {
  const { state, onStep, actions, iconSrc } = props;
  const t = useT();
  const [direction, pickDirection] = useState<string>();
  const picked = direction ?? (state.plan?.brandChanged ? state.plan.theme : undefined);
  // The looks of the product's own, when the Brand step made them (or is making them).
  const progress = looksProgress(state);
  const looks = progress && looksPage(state, progress, direction, t, onStep);
  const brand = looks?.brand ?? productBrand(brandProps(state, t, picked), state, t);
  const writing = state.chats?.some((chat) => !chat.change && chat.state === 'running') ?? false;
  const upload = useIconUpload(viewerCanBuild(state) ? actions.uploadIcon : undefined);
  const icon: AppIconCardProps | undefined = brand.icon && {
    ...brand.icon,
    src: iconSrc,
    pending: !!state.appIcon && !iconSrc,
    ...upload,
    onAskIcon: onStep && (() => onStep(newChatFor('brand'), t('studio.start.icon.request'))),
  };
  const onPick = (id?: string) => {
    pickDirection(id);
    const name = brand.directions.find((item) => item.id === id)?.name;
    const words = looks ? 'studio.looks.use' : 'studio.loop.brand.apply';
    // The send's promise keeps the pressed button busy until the brand's chat answers.
    return name ? onStep?.(newChatFor('brand'), t(words, { name })) : undefined;
  };
  return (
    <BrandStep
      key={`${brand.brandPick.id}:${writing}:${state.plan?.theme}:${state.plan?.brandChanged ?? false}:${state.plan?.themeFingerprint}`}
      {...props}
      brand={brand}
      icon={icon}
      writing={writing}
      onPick={onPick}
      looks={looks}
    />
  );
}

function productBrand(brand: BrandSample, state: StudioState, t: T): BrandSample {
  const tokens: Record<string, string> = {
    Brand: 'brand-solid',
    Tint: 'brand-tint',
    Ground: 'surface-page',
    Ink: 'text-strong',
  };
  const applied = state.plan?.themeDirection?.trim() || undefined;
  const same = (name: string) => name.trim().toLowerCase() === applied?.toLowerCase();
  return {
    ...brand,
    directions: brand.directions
      .filter(
        (direction) =>
          direction.id === state.plan?.theme ||
          !applied ||
          ![
            direction.name,
            ...['en', 'es'].map((lng) => t(`studio.loop.brand.dir.${direction.id}.name`, { lng })),
          ].some(same),
      )
      .map((direction) =>
        direction.id !== state.plan?.theme
          ? direction
          : {
              ...direction,
              name: applied ?? state.product.name,
              description: applied
                ? t('studio.loop.brand.chosenFrom', {
                    base: t(`studio.loop.brand.base.${direction.id}`),
                    direction: applied,
                  })
                : brandFrom(direction.id, t),
              line: '',
              voice: state.plan?.themeVoice ?? '',
              // Preset descriptions do not describe a customized product.
              type: '',
              radius: undefined,
              // The app's default is its product theme; requesting the base would draw the preset instead.
              theme: '',
              colors: direction.colors.flatMap(({ name }) => {
                const value = state.plan?.themeColors?.[tokens[name] ?? ''];
                return value ? [{ name, value }] : [];
              }),
            },
      ),
  };
}

interface BrandStepProps extends Props {
  brand: BrandSample;
  /** The looks' page: whether the picked one is applied, its heading, and the starter it approves as. */
  looks?: {
    applied: boolean;
    page?: BrandPageProps['looks'];
    base: (id: string) => string;
  };
  icon?: AppIconCardProps;
  writing: boolean;
  onPick: (id?: string) => void;
}

function BrandStep(props: BrandStepProps) {
  const { state, actions, brand, icon, writing, onPick, looks } = props;
  const t = useT();
  // Brand reviews its own explicit set; planning's unsaved list is a different boundary.
  const draft = usePlanningSave(
    { ...state, plan: state.plan && { ...state.plan, unsaved: undefined } },
    'brand',
    actions,
    writing,
  );
  const signing = useDesignApproval(brand.brandPick.id);
  const level = state.effectiveLevel;
  const applied = looks ? looks.applied : state.plan?.theme === brand.brandPick.id;
  const approval = brandApproval(state, brand);
  useListOnOpen(approval ? undefined : draft, viewerCanBuild(state));
  return (
    <>
      <BrandChangedCard changed={state.plan?.brandChanged} />
      <BrandPage
        sample={brand}
        icon={icon}
        looks={looks?.page}
        level={level ?? null}
        picked={brand.brandPick.id}
        onPick={onPick}
        sub={
          applied
            ? brand.directions.find((item) => item.id === brand.brandPick.id)?.description
            : t('studio.loop.brand.applying')
        }
        approvalPending={!applied}
        needsRight={missingApproval(state.viewer, 'approve:brand')}
        approvalWhy={!state.plan?.themeFingerprint ? t('studio.loop.brand.whyColors') : undefined}
        draft={approval ? undefined : draft}
        approval={approval}
        approvedBy={approval?.name}
        approvalResult={signing.result}
        {...brandHandlers(props, signing, applied && draft.save?.state === 'saved', t)}
      />
    </>
  );
}

function brandApproval(state: StudioState, brand: BrandSample): BrandApproval | undefined {
  const signature = state.plan?.brand?.signatures[0];
  const direction = brand.directions.find((item) => item.id === brand.brandPick.id)?.name;
  if (!signature || !direction) return;
  return {
    name: signature.by,
    at: signature.at,
    direction,
    commit: signature.commit,
    ...(signature.agent
      ? { agent: signature.agent, forYou: choiceForViewer(signature.by, state.viewer) }
      : {}),
  };
}

function brandHandlers(
  { state, onStep, actions, writing, looks }: BrandStepProps,
  signing: ReturnType<typeof useDesignApproval>,
  saved: boolean,
  t: ReturnType<typeof useT>,
) {
  const fingerprint = state.plan?.themeFingerprint;
  return {
    onChoose: onStep && ((label: string) => onStep(newChatFor('brand'), label)),
    onChangeChoice:
      onStep &&
      (() =>
        onStep(
          newChatFor('brand'),
          t('studio.auto.changeRequest', { step: t('studio.frame.page.brand') }),
        )),
    onJourneys: onStep && ((label: string) => onStep(newChatFor('journeys'), label)),
    onApprove:
      actions.approve && !writing && saved && fingerprint
        ? (id: string) =>
            void signing.approve(() => actions.approve?.(looks ? looks.base(id) : id, fingerprint))
        : undefined,
  };
}
