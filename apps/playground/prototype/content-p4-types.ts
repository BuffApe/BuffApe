// Draft P4's section shapes: a button, a picture and each site block an owner saves.
import type { IconName } from '../../../packages/admin-shell/src/components/icons.ts';

/** A button's words and where it goes. */
export interface Action {
  label: string;
  path: string;
}
/** A picture stand-in: drawn from the theme here, an upload with alt text when built. */
export interface Picture {
  alt: string;
  /** Which drawing stands in for it. */
  scene: 'desk' | 'hills' | 'board';
}

export type Section =
  | {
      id: string;
      type: 'hero';
      v: 1;
      title: string;
      text?: string;
      primary?: Action;
      secondary?: Action;
      image?: Picture;
    }
  | {
      id: string;
      type: 'features';
      v: 1;
      title?: string;
      text?: string;
      items: readonly { icon?: IconName; title: string; text: string }[];
    }
  | {
      id: string;
      type: 'steps';
      v: 1;
      title?: string;
      items: readonly { title: string; text: string }[];
    }
  | { id: string; type: 'quote'; v: 1; text: string; name: string; role?: string }
  | {
      id: string;
      type: 'faq';
      v: 1;
      title?: string;
      items: readonly { q: string; a: string }[];
    }
  | {
      id: string;
      type: 'cards';
      v: 1;
      title?: string;
      items: readonly {
        title: string;
        text: string;
        path: string;
        label?: string;
        image?: Picture;
      }[];
    }
  | {
      id: string;
      type: 'band';
      v: 1;
      title: string;
      text?: string;
      action: Action;
      tone: 'brand' | 'quiet';
    }
  | {
      id: string;
      type: 'text';
      v: 1;
      title?: string;
      paragraphs: readonly string[];
    }
  | {
      id: string;
      type: 'plans';
      v: 1;
      currency: string;
      plans: readonly {
        name: string;
        price: number;
        per?: 'person' | 'month';
        text: string;
        points: readonly string[];
        action: Action;
        popular?: boolean;
      }[];
      /** The comparison: each row a feature, each cell a plan's (true, false or short words). */
      compare?: readonly { label: string; cells: readonly (boolean | string)[] }[];
    };
