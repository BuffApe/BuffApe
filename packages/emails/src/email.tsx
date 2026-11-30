// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { isRtl, type T } from '@buffcore/i18n';
import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Preview,
  render,
  Section,
  Text,
} from '@react-email/components';
import type { ReactNode } from 'react';

/** What every email knows: who it's from, in which language, and how to say things. */
export interface EmailContext {
  t: T;
  locale: string;
  productName: string;
}

/** An email template: a subject and a body, both written through `t()`. */
export interface EmailTemplate<P> {
  key: string;
  subject: (props: P, ctx: EmailContext) => string;
  preview?: (props: P, ctx: EmailContext) => string;
  Body: (props: P & { ctx: EmailContext }) => ReactNode;
}

export function defineEmail<P>(template: EmailTemplate<P>): EmailTemplate<P> {
  return template;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const page = {
  backgroundColor: '#f6f7f9',
  fontFamily: '"Public Sans", "Noto Sans", Arial, sans-serif',
  margin: 0,
};
const card = {
  backgroundColor: '#ffffff',
  borderRadius: 14,
  border: '1px solid #e3e6ea',
  margin: '32px auto',
  maxWidth: 520,
  padding: 32,
};
const footer = { color: '#5c6470', fontSize: 13, lineHeight: '20px', margin: 0 };

/** One plain layout for every email: quiet, readable, right-to-left aware. */
function Layout({
  ctx,
  preview,
  children,
}: {
  ctx: EmailContext;
  preview?: string;
  children: ReactNode;
}) {
  return (
    <Html lang={ctx.locale} dir={isRtl(ctx.locale) ? 'rtl' : 'ltr'}>
      <Head />
      {preview ? <Preview>{preview}</Preview> : null}
      <Body style={page}>
        <Container style={card}>
          {children}
          <Hr style={{ borderColor: '#e3e6ea', margin: '24px 0' }} />
          <Section>
            <Text style={footer}>
              {ctx.t('emails.footer.sentBy', { product: ctx.productName })}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export async function renderEmail<P>(
  template: EmailTemplate<P>,
  props: P,
  ctx: EmailContext,
): Promise<RenderedEmail> {
  const preview = template.preview?.(props, ctx);
  const element = (
    <Layout ctx={ctx} {...(preview ? { preview } : {})}>
      <template.Body {...props} ctx={ctx} />
    </Layout>
  );
  return {
    subject: template.subject(props, ctx),
    html: await render(element),
    text: await render(element, { plainText: true }),
  };
}

export const textStyle = { color: '#1d232b', fontSize: 16, lineHeight: '24px', margin: '0 0 16px' };
export const codeStyle = {
  backgroundColor: '#f1f3f5',
  borderRadius: 10,
  color: '#1d232b',
  fontFamily: '"IBM Plex Mono", Consolas, monospace',
  fontSize: 28,
  letterSpacing: '0.2em',
  margin: '8px 0 16px',
  padding: '12px 16px',
  textAlign: 'center' as const,
};

/**
 * Paragraphs in the body's text style, from words already through `t()`: a template's `Body`
 * without JSX, so an extension's emails need no React of their own.
 */
export const paragraphs = (...texts: readonly string[]): ReactNode =>
  texts.map((text) => (
    <Text key={text} style={textStyle}>
      {text}
    </Text>
  ));
