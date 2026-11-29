'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

const KNOWN_CODES = [
  'GENERIC',
  'FORBIDDEN',
  'UNAUTHENTICATED',
  'RATE_LIMITED',
  'INVALID_INPUT',
  'BAD_ORIGIN',
  'ADMIN_NOT_FOUND',
  'ADMIN_SLUG_TAKEN',
  'ADMIN_SKU_TAKEN',
  'ADMIN_INVALID_PRICE',
  'ADMIN_NOT_PUBLISHABLE',
  'ADMIN_TOO_MANY_VARIANTS',
  'ADMIN_DUPLICATE',
  'ADMIN_BARCODE_TAKEN',
  'ADMIN_TOO_MANY_IMAGES',
  'ADMIN_CATEGORY_CYCLE',
  'ADMIN_CATEGORY_TOO_DEEP',
  'STOCK_BELOW_ZERO',
  'STOCK_BELOW_RESERVED',
  'STOCK_ABOVE_MAX',
  'STOCK_REQUEST_REUSED',
  'STOCK_VARIANT_NOT_FOUND',
  'STOCK_INVALID_CHANGE',
  'ORDER_NOT_SHIPPABLE',
  'ORDER_NOT_CANCELLABLE',
  'ORDER_NOT_CONFIRMABLE',
  'ORDER_TRANSITION_INVALID',
  'TRANSFER_AMOUNT_MISMATCH',
  'STOCK_COUNTER_DRIFT',
  'REFUND_BUDGET_EXCEEDED',
  'REFUND_NO_PROVIDER',
  'REFUND_NOT_ALLOWED',
  'CHECKOUT_INSUFFICIENT_STOCK',
  'ORDER_PAYMENT_OPEN',
  'WAYBILL_NOT_ALLOWED',
  'WAYBILL_IN_PROGRESS',
  'WAYBILL_NOT_CONFIGURED',
  'ORDER_HAS_WAYBILL',
  'ADMIN_LAST_OWNER',
  'ADMIN_SELF_CHANGE',
  'ADMIN_EMAIL_TAKEN',
  'ADMIN_WEAK_PASSWORD',
  'LEGAL_NOT_FOUND',
  'LEGAL_NOT_DRAFT',
  'LEGAL_EMPTY',
  'LEGAL_START_TAKEN',
  'LEGAL_START_TOO_EARLY',
] as const;

/** Promo failures are worded in the promo namespace: it reaches only roles that may open the promo tab. */
const PROMO_CODES = [
  'PROMO_NOT_FOUND',
  'PROMO_CODE_TAKEN',
  'PROMO_LOCKED',
  'PROMO_LIMIT_BELOW_USED',
  'PROMO_DATES',
  'PROMO_SCOPE_TARGET',
  'PROMO_TIME',
] as const;

/** Banner failures are worded in the banner namespace (reaches only roles that may edit banners). */
const BANNER_CODES = [
  'BANNER_NOT_FOUND',
  'BANNER_INCOMPLETE',
  'BANNER_DATES',
  'BANNER_TOO_MANY',
] as const;

/** Blog failures are worded in the blog namespace (reaches only roles that may edit the blog). */
const BLOG_CODES = ['BLOG_NOT_FOUND', 'BLOG_SLUG_TAKEN', 'BLOG_EMPTY', 'BLOG_TIME'] as const;

/** CMS page and link keyword failures are worded in the pages namespace (reaches only roles that may edit pages). */
const PAGES_CODES = [
  'CMS_NOT_FOUND',
  'CMS_SLUG_TAKEN',
  'CMS_EMPTY',
  'CMS_KEYWORD_TAKEN',
  'CMS_KEYWORD_TARGET',
  'CMS_KEYWORD_NOT_FOUND',
  'CMS_KEYWORD_TOO_MANY',
] as const;

export type ActionOutcome = { ok: true; data?: unknown } | { ok: false; code: string };
export interface FormMessage {
  kind: 'ok' | 'error';
  text: string;
}

/**
 * Runs an admin action from a form: shows the result in a live region, maps a failure code to its
 * message (an unknown code becomes the generic one: a code is never shown as is).
 */
export function useAdminAction() {
  const t = useTranslations('admin.errors');
  const promo = useTranslations('admin.promo.errors');
  const banner = useTranslations('admin.banners.errors');
  const blog = useTranslations('admin.blog.errors');
  const pagesErrors = useTranslations('admin.pages.errors');
  const [message, setMessage] = useState<FormMessage | null>(null);
  const [pending, startTransition] = useTransition();

  function run(
    action: () => Promise<ActionOutcome>,
    okText: string | ((data: unknown) => string),
    onOk?: () => void,
  ): void {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        setMessage({ kind: 'ok', text: typeof okText === 'string' ? okText : okText(result.data) });
        onOk?.();
      } else {
        const promoCode = PROMO_CODES.find((code) => code === result.code);
        const bannerCode = BANNER_CODES.find((code) => code === result.code);
        const blogCode = BLOG_CODES.find((code) => code === result.code);
        const pagesCode = PAGES_CODES.find((code) => code === result.code);
        const known = KNOWN_CODES.find((code) => code === result.code) ?? 'GENERIC';
        setMessage({
          kind: 'error',
          text:
            promoCode !== undefined
              ? promo(promoCode)
              : bannerCode !== undefined
                ? banner(bannerCode)
                : blogCode !== undefined
                  ? blog(blogCode)
                  : pagesCode !== undefined
                    ? pagesErrors(pagesCode)
                    : t(known),
        });
      }
    });
  }
  return { message, pending, run, setMessage };
}

/** The text fields of a form as strings; a checkbox is `true` when checked. */
export function readForm(form: HTMLFormElement): FormData {
  return new FormData(form);
}

export const textOf = (data: FormData, name: string): string => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};

/** `data[key]` when `data` is an object that has it, else undefined (an action's data arrives as unknown). */
export function dataField(data: unknown, key: string): unknown {
  return typeof data === 'object' && data !== null
    ? Object.entries(data).find(([name]) => name === key)?.[1]
    : undefined;
}
