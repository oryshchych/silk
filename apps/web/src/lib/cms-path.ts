import { isInfoSlug } from '@store/shared/cms';

export interface InfoPath {
  locale: 'uk' | 'en';
  slug: string;
}

/** `/info/<slug>` and `/en/info/<slug>`; the slug is whatever the client sent (still encoded). Null for any other path. */
export function parseInfoPath(pathname: string): InfoPath | null {
  const match = /^\/(en\/)?info\/([^/]+)$/.exec(pathname);
  const slug = match?.[2];
  if (match === null || slug === undefined) return null;
  return { locale: match[1] === undefined ? 'uk' : 'en', slug };
}

/** The gate key, or null when the word cannot exist (wrong shape): it never reaches the database. */
export const infoGateKey = (path: InfoPath): string | null =>
  isInfoSlug(path.slug) ? `${path.locale}:${path.slug}` : null;
