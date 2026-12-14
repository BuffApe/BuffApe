import { approvalHolds, approvalSchema } from '@buffcore/contracts/approvals';
import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import type { StudioActions } from '../../app/actions.ts';
import { looksProgress } from '../../app/brand-looks.ts';
import { newChatFor } from '../../app/chat.ts';
import { choiceForViewer, missingApproval } from '../../app/choice-person.ts';
import { brandProps } from '../../app/loop.ts';
import { type BrandApproval, BrandChangedCard, baseName, brandFrom } from './BrandApproval.tsx';
import { BrandPage, type BrandPageProps, type BrandSample } from './BrandPage.tsx';
import { looksPage } from './ServedLooks.tsx';
import { saveDefaults } from './saveDefaults.ts';
import { useDesignApproval } from './useDesignApproval.ts';
import { useListOnOpen, usePlanningSave, viewerCanBuild } from './usePlanningSave.ts';

interface Props {
  state: StudioState;
  actions: StudioActions;
  onStep?: (body: NewChat, text: string) => void;
}

export function ServedBrand(props: Props) {
  const { state, onStep } = props;
  const t = useT();
  const [direction, pickDirection] = useState<string>();
  // "See all three": the three looks again, with the one in use marked, until one is picked.
  const [showAll, setShowAll] = useState(false);
  const picked = direction ?? (state.plan?.brandChanged ? state.plan.theme : undefined);
  // The looks of the product's own, when the Brand step made them (or is making them).
  const progress = looksProgress(state);
  const looks = progress && looksPage(state, progress, direction, t, onStep);
  const brand = looks?.brand ?? productBrand(brandProps(state, t, picked), state, t);
  const writing = state.chats?.some((chat) => !chat.change && chat.state === 'running') ?? false;
  const inUse = looks ? state.plan?.themeKey : state.plan?.theme;
  const onPick = (id?: string) => {
    if (!id) {
      setShowAll(true);
      return undefined;
    }
    setShowAll(false);
    pickDirection(id);
    // Back to the look already in use: nothing to ask the agent.
    if (id === inUse && id === brand.brandPick.id) return undefined;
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
      writing={writing}
      onPick={onPick}
      looks={looks}
      showAll={showAll}
      inUse={inUse}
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
              description:
                applied && baseName(direction.id, t)
                  ? t('studio.loop.brand.chosenFrom', {
                      base: baseName(direction.id, t),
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
  writing: boolean;
  onPick: (id?: string) => void;
  /** Draw the three looks instead of the picked one, marking `inUse`. */
  showAll?: boolean;
  inUse?: string;
}

function BrandStep(props: BrandStepProps) {
  const { state, actions, brand, writing, onPick, looks, showAll, inUse } = props;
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
        looks={looks?.page}
        level={level ?? null}
        picked={showAll ? undefined : brand.brandPick.id}
        inUse={showAll ? inUse : undefined}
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
        {...brandHandlers(props, signing, applied, draft.save?.state === 'saved', t)}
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
  applied: boolean,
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
    // One press (Approve): save the step's files, sign the brand, then open the journeys.
    onApprove:
      actions.approve && !writing && applied && fingerprint
        ? (id: string) =>
            void signing.approve(async () => {
              if (!saved) {
                const save = await saveDefaults(actions, 'brand');
                if (!save.ok) return { error: save.detail ?? t('studio.save.failed') };
              }
              const answer = await actions.approve?.(looks ? looks.base(id) : id, fingerprint);
              const signed = approvalSchema.safeParse(answer);
              if (signed.success && approvalHolds(signed.data, new Date()))
                onStep?.(newChatFor('journeys'), t('studio.loop.planning.journeys.write'));
              return answer;
            })
        : undefined,
  };
}
