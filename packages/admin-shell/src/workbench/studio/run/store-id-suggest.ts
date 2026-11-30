// A store ID for a new platform: the real one when the app already holds it, else one made from the
// domain the person typed in the Release form, else only a hint. Never an invented example ID.

export interface StoreIdInput {
  /** The ID the app holds now, and whether it is only the template's placeholder. */
  current?: string;
  placeholder?: boolean;
  /** The domain typed in the Release form, if any. */
  domain?: string;
  /** The product's name, for the last part of the ID. */
  name: string;
}

export interface StoreIdSuggestion {
  id: string;
  /** A real ID already in the app: shown, not editable. */
  fixed: boolean;
  /** Made from the person's domain (not typed, not already in the app). */
  suggested: boolean;
}

const LABEL = /^[a-z][a-z0-9]*$/;

/** A reverse-domain ID the stores accept: two or more parts, each starting with a letter. */
export function validStoreId(id: string): boolean {
  const parts = id.split('.');
  return parts.length >= 2 && parts.every((p) => /^[a-z][a-z0-9_]*$/i.test(p));
}

/** `https://www.Acme.co.uk/x` becomes `uk.co.acme`; a domain with a bad label gives none. */
function reversed(domain: string): string | null {
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/^www\./, '');
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  return labels.reverse().join('.');
}

/** The ID to prefill, or an empty one (the field then shows only the hint). */
export function suggestStoreId(input: StoreIdInput): StoreIdSuggestion {
  if (input.current && !input.placeholder && validStoreId(input.current))
    return { id: input.current, fixed: true, suggested: false };
  const base = input.domain ? reversed(input.domain) : null;
  if (!base) return { id: '', fixed: false, suggested: false };
  const last = input.name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'app';
  const id = `${base}.${/^[a-z]/.test(last) ? last : `app${last}`}`;
  return { id, fixed: false, suggested: true };
}
