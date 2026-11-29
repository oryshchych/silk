/**
 * CMS page and link keyword DTOs. The public page shape holds what the storefront renders; the admin shapes add what the editor changes.
 * Explicit field lists.
 */
import { z } from 'zod';

const instant = z.iso.datetime({ offset: true });

export const publicPageDto = z.object({
  slug: z.string(),
  title: z.string(),
  bodyHtml: z.string(),
  updatedAt: instant,
  metaTitle: z.string().nullable(),
  metaDescription: z.string().nullable(),
  noindex: z.boolean(),
  /** The languages this page has a body in (a hreflang pair exists only when both are here). */
  locales: z.array(z.enum(['uk', 'en'])),
});
export type PublicPageDto = z.output<typeof publicPageDto>;

export const adminPageRowDto = z.object({
  id: z.uuid(),
  slug: z.string(),
  titleUk: z.string(),
  titleEn: z.string(),
  isActive: z.boolean(),
  hasUk: z.boolean(),
  hasEn: z.boolean(),
  updatedAt: instant,
});
export type AdminPageRowDto = z.output<typeof adminPageRowDto>;

export const adminPageDto = adminPageRowDto.extend({
  contentUk: z.string().nullable(),
  contentEn: z.string().nullable(),
  metaTitleUk: z.string().nullable(),
  metaTitleEn: z.string().nullable(),
  metaDescriptionUk: z.string().nullable(),
  metaDescriptionEn: z.string().nullable(),
  noindex: z.boolean(),
});
export type AdminPageDto = z.output<typeof adminPageDto>;

export const linkKeywordDto = z.object({
  id: z.uuid(),
  locale: z.enum(['uk', 'en']),
  keyword: z.string(),
  targetPath: z.string(),
  isActive: z.boolean(),
  /** False when the target product or category is hidden or gone: the keyword is not applied until it is back. */
  targetLive: z.boolean(),
});
export type LinkKeywordDto = z.output<typeof linkKeywordDto>;
