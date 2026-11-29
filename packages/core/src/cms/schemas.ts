/**
 * Input of the CMS admin: the allowlist of what an action can set. Text is cleaned of control and invisible characters, the body is
 * Markdown (rendered and sanitised when read), the address is set once (a public URL), a keyword is the same character set the database
 * CHECK allows, and a target is a product or category path of this shop. The text of a page must fit the one request that carries it.
 */
import { z } from 'zod';

import {
  BLOG_SLUG,
  BLOG_SLUG_MAX,
  POST_FORM_MAX_BYTES,
  postPayloadBytes,
} from '@store/shared/blog';
import { KEYWORD_PATTERN, LINK_TARGET_PATTERN } from '@store/shared/cms';
import { cleanText } from '@store/shared/content-text';
import { MAX_RICH_TEXT_CHARS } from '@store/shared/rich-text';

const line = (max: number) =>
  z
    .string()
    .refine((value) => !value.includes('\u0000'))
    .overwrite(cleanText)
    .trim()
    .max(max);
const optionalLine = (max: number) => line(max).transform((value) => (value === '' ? null : value));
const body = z
  .string()
  .max(MAX_RICH_TEXT_CHARS)
  .refine((value) => !value.includes('\u0000'))
  .transform((value) => value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim())
  .transform((value) => (value === '' ? null : value));

const fields = {
  titleUk: line(300).pipe(z.string().min(1)),
  titleEn: line(300).pipe(z.string().min(1)),
  contentUk: body,
  contentEn: body,
  metaTitleUk: optionalLine(200),
  metaTitleEn: optionalLine(200),
  metaDescriptionUk: optionalLine(400),
  metaDescriptionEn: optionalLine(400),
  noindex: z.boolean(),
  isActive: z.boolean(),
};

const slug = z
  .string()
  .trim()
  .max(BLOG_SLUG_MAX)
  .refine((value) => BLOG_SLUG.test(value), 'lower-case words joined by hyphens');

const withinPayload = (input: Record<string, unknown>, ctx: z.RefinementCtx): void => {
  const text = Object.fromEntries(
    Object.entries(input).filter(([key]) => key !== 'slug' && key !== 'id'),
  );
  if (postPayloadBytes(text) > POST_FORM_MAX_BYTES) {
    ctx.addIssue({ code: 'custom', message: 'the page is larger than one request can carry' });
  }
};

export const pageCreateSchema = z.object({ slug, ...fields }).superRefine(withinPayload);
export type PageCreateInput = z.output<typeof pageCreateSchema>;
export const pageUpdateSchema = z.object({ id: z.uuid(), ...fields }).superRefine(withinPayload);
export type PageUpdateInput = z.output<typeof pageUpdateSchema>;
export const cmsIdSchema = z.object({ id: z.uuid() });

export const keywordCreateSchema = z.object({
  locale: z.enum(['uk', 'en']),
  keyword: z
    .string()
    .trim()
    .refine(
      (value) => KEYWORD_PATTERN.test(value),
      'letters, digits, spaces, hyphens and apostrophes, 2 to 60 characters',
    ),
  targetPath: z
    .string()
    .trim()
    .refine((value) => LINK_TARGET_PATTERN.test(value), 'a product or a category of this shop'),
});
export type KeywordCreateInput = z.output<typeof keywordCreateSchema>;
