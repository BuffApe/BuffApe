// Draft P3's one view for the scene list (one name, so scenes.ts's union stays small, TS2590): the
// studio's Content place in the studio's frame, and the console's one-time starter notice.

import type { AgentMessage } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import { BlocksPage } from './content-p3-blocks.tsx';
import { ChangePage } from './content-p3-change.tsx';
import { StarterNotice } from './content-p3-console.tsx';
import {
  added,
  blogBlocks,
  breakingChange,
  cleanChange,
  docsBlocks,
  post,
} from './content-p3-data.ts';
import { P3Studio } from './content-p3-frame.tsx';
import { KindPage } from './content-p3-kind.tsx';
import { AddPiece, NoPieces, PieceList } from './content-p3-pieces.tsx';
import { TemplatesPage } from './content-p3-templates.tsx';

export type P3Screen =
  | 'empty'
  | 'add'
  | 'pieces'
  | 'kind'
  | 'blocks'
  | 'blocks-blog'
  | 'change'
  | 'change-breaks'
  | 'templates'
  | 'console';

export interface ContentP3Props {
  screen: P3Screen;
  phone?: boolean;
  rtl?: boolean;
  /** The product's name and the agent's talk: data the page shows as it is. */
  product: string;
  talk: readonly AgentMessage[];
}

export function ContentP3({ screen, phone, rtl, talk }: ContentP3Props) {
  if (screen === 'console') return <StarterNotice />;
  return (
    <P3Studio phone={phone} rtl={rtl} talk={talk}>
      <Screen screen={screen} />
    </P3Studio>
  );
}

function Screen({ screen }: { screen: Exclude<P3Screen, 'console'> }) {
  switch (screen) {
    case 'empty':
      return <NoPieces />;
    case 'add':
      return <AddPiece />;
    case 'pieces':
      return <PieceList ids={added} />;
    case 'kind':
      return <KindPage kind={post} />;
    case 'blocks':
      return <BlocksPage piece="docs" blocks={docsBlocks} />;
    case 'blocks-blog':
      return <BlocksPage piece="blog" blocks={blogBlocks} />;
    case 'change':
      return <ChangePage change={cleanChange} />;
    case 'change-breaks':
      return <ChangePage change={breakingChange} />;
    case 'templates':
      return <TemplatesPage />;
  }
}
