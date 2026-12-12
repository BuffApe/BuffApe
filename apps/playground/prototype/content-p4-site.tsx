// Draft P4's site templates: home, landing (a campaign with one call to action), about and
// pricing. Each is a list of site sections in P2's frame; a starter draft the owner edits.
import { siteLinks } from './content-p2-data.ts';
import { about, home, landing, pricing, type Section, start } from './content-p4-data.ts';
import { arCta, arFooter, arHome, arLinks } from './content-p4-data-ar.ts';
import { SiteFrame } from './content-p4-frame.tsx';
import { Sections } from './content-p4-section.tsx';

export type Template = 'home' | 'landing' | 'about' | 'pricing' | 'home-ar';

export interface ContentP4SiteProps {
  phone?: boolean;
  language: string;
  template: Template;
}

const pages: Record<Exclude<Template, 'home-ar'>, readonly Section[]> = {
  home,
  landing,
  about,
  pricing,
};

export function ContentP4Site({ phone, language, template }: ContentP4SiteProps) {
  if (template === 'home-ar')
    return (
      <SiteFrame phone={phone} language="ar" own="ar" links={arLinks} footer={arFooter} cta={arCta}>
        <Sections blocks={arHome} phone={phone} />
      </SiteFrame>
    );
  const landingCta = landing[0]?.type === 'hero' ? landing[0].primary?.label : undefined;
  return (
    <SiteFrame
      phone={phone}
      language={language}
      links={siteLinks}
      cta={template === 'landing' ? landingCta : start.label}
      campaign={template === 'landing'}
    >
      <Sections blocks={pages[template]} phone={phone} />
    </SiteFrame>
  );
}
