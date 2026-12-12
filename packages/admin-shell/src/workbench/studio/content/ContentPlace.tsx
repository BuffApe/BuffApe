// The studio's Content place (CT14, P3): what the product publishes, read from its composition
// and this computer's development data by the studio's server. Four tabs (Pieces, Kinds, Blocks,
// Templates); a kind's page and a block's change open from them. Adding a piece shows its command
// to copy; "Start a draft" opens the console's editor on a draft made from a template.
import { useT } from '@buffcore/i18n/react';
import { useCallback, useEffect, useState } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Loading } from '../../../components/states.tsx';
import { AddPieceSheet } from './AddPieceSheet.tsx';
import { BlocksTab } from './BlocksTab.tsx';
import { ChangePage } from './ChangePage.tsx';
import { KindList, KindPage } from './KindsTab.tsx';
import { NoPieces, PieceList } from './PiecesTab.tsx';
import { ContentPage, type ContentTab, usePieceName } from './parts.tsx';
import { TemplatesTab } from './TemplatesTab.tsx';
import type { ContentActions, ContentAnswer, PieceKey } from './types.ts';

type Said = { tone: 'success' | 'error'; text: string };
type Open = { kind?: string; change?: string };

export interface ContentPlaceProps {
  product: string;
  actions: ContentActions;
  /** Opens a page in a new tab (the console's editor). */
  openUrl?: (url: string) => void;
}

export function ContentPlace({
  product,
  actions,
  openUrl = (u) => window.open(u, '_blank'),
}: ContentPlaceProps) {
  const t = useT();
  const name = usePieceName();
  const [answer, setAnswer] = useState<ContentAnswer>();
  const [failed, setFailed] = useState<string>();
  const [tab, setTab] = useState<ContentTab>('pieces');
  const [open, setOpen] = useState<Open>({});
  const [piece, setPiece] = useState<string>();
  const [adding, setAdding] = useState<PieceKey>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>();
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const read = await actions.read(signal);
      if (signal?.aborted) return;
      if ('error' in read) return setFailed(read.error);
      setFailed(undefined);
      setAnswer(read);
    },
    [actions],
  );
  useEffect(() => {
    const stop = new AbortController();
    void load(stop.signal);
    return () => stop.abort();
  }, [load]);
  const start = async (key: string) => {
    setBusy(true);
    const result = await actions.draft(key);
    setBusy(false);
    if ('error' in result)
      return setSaid({
        tone: 'error',
        text: t('studio.content.templates.failed', { reason: result.message ?? result.error }),
      });
    openUrl(result.url);
  };
  const go = (next: ContentTab) => {
    setTab(next);
    setOpen({});
  };
  const banner = said && (
    <Banner tone={said.tone} onDismiss={() => setSaid(undefined)}>
      {said.text}
    </Banner>
  );
  const sheet = adding && <AddPieceSheet piece={adding} onClose={() => setAdding(undefined)} />;
  if (!answer)
    return (
      <ContentPage product={product}>
        {failed ? (
          <Banner
            tone="error"
            action={
              <Button variant="secondary" size="sm" onClick={() => void load()}>
                {t('studio.content.retry')}
              </Button>
            }
          >
            {t(
              failed === 'development_only'
                ? 'studio.content.devOnly'
                : 'studio.content.unavailable',
            )}
          </Banner>
        ) : (
          <Loading label={t('studio.content.loading')} />
        )}
      </ContentPage>
    );
  const content = answer.content;
  if (!content?.pieces.length)
    return (
      <ContentPage product={product}>
        {banner}
        <NoPieces onAdd={setAdding} />
        {sheet}
      </ContentPage>
    );
  const kind = open.kind ? content.kinds.find((k) => k.kind === open.kind) : undefined;
  if (kind)
    return (
      <ContentPage
        product={product}
        crumbs={[t('studio.frame.page.content'), t('studio.content.tab.kinds')]}
        title={kind.kind}
        sub={t('studio.content.kind.sub', { piece: name(kind.piece), layout: kind.layout })}
        actions={
          <Button variant="ghost" icon="arrow-left" onClick={() => setOpen({})}>
            {t('studio.content.back')}
          </Button>
        }
      >
        <KindPage kind={kind} roles={content.roles} />
      </ContentPage>
    );
  const block = open.change ? content.blocks.find((b) => b.type === open.change) : undefined;
  if (block?.change)
    return (
      <ContentPage
        product={product}
        crumbs={[t('studio.frame.page.content'), t('studio.content.tab.blocks')]}
        title={block.type}
        sub={t('studio.content.change.sub', { from: block.change.from, to: block.change.to })}
        actions={
          <Button variant="ghost" icon="arrow-left" onClick={() => setOpen({})}>
            {t('studio.content.back')}
          </Button>
        }
      >
        <ChangePage
          block={block}
          change={block.change}
          css={content.css}
          adminUrl={answer.adminUrl}
          branch={answer.branch}
          onAgain={() => void load()}
        />
      </ContentPage>
    );
  return (
    <ContentPage
      product={product}
      tab={tab}
      onTab={go}
      actions={
        answer.available.length > 0 && (
          <Button icon="plus" onClick={() => setAdding(answer.available[0])}>
            {t('studio.content.add')}
          </Button>
        )
      }
    >
      {banner}
      {tab === 'pieces' && (
        <PieceList
          answer={answer}
          onAdd={setAdding}
          onOpen={(key) => {
            setPiece(key);
            go('blocks');
          }}
        />
      )}
      {tab === 'kinds' && <KindList kinds={content.kinds} onOpen={(k) => setOpen({ kind: k })} />}
      {tab === 'blocks' && (
        <BlocksTab
          blocks={content.blocks}
          css={content.css}
          piece={piece}
          onPiece={setPiece}
          onChange={(type) => setOpen({ change: type })}
        />
      )}
      {tab === 'templates' && (
        <TemplatesTab
          templates={content.templates}
          css={content.css}
          available={answer.available}
          busy={busy}
          onStart={(key) => void start(key)}
          onAdd={setAdding}
        />
      )}
      {sheet}
    </ContentPage>
  );
}
