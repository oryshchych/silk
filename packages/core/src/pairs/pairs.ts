/**
 * "Bought together" (phase 11, F). A nightly worker job fills `product_pairs` from PAID orders; the product page only reads it.
 *
 *  - never at request time: the page reads at most twelve rows by primary key prefix, the aggregate runs in the job;
 *  - what counts: an order that is paid (or partly refunded) and neither cancelled nor returned, placed in the last 12 months, with
 *    2 to 20 distinct products (a bulk order says nothing about "together" and would make the self-join large);
 *  - both products must be active physical products when the job runs; a pair needs `MIN_CO_ORDERS` distinct orders to be stored,
 *    and at most `MAX_PARTNERS` partners are kept per product (ties go to the lowest id);
 *  - shown only for a partner the storefront shows right now (`visibleProduct`) with a variant that can be bought now.
 */
import { sql } from 'drizzle-orm';

import type { Reader, Tx } from '@store/db/types';
import { productCardDto, type ProductCardDto } from '@store/shared/dto/catalog';
import { serialize } from '@store/shared/dto/serialize';
import { z } from 'zod';

import { fetchMainImages } from '../catalog/images.ts';
import {
  availableVariant,
  localized,
  queryRows,
  visibleProduct,
  type SiteLocale,
} from '../catalog/sql.ts';

export const MIN_CO_ORDERS = 5;
/** Stored per product: more than the page shows, so a partner that is hidden or sold out later does not empty the row. */
export const MAX_PARTNERS = 30;
/** How many partners the page shows. */
export const SHOWN_PARTNERS = 4;
const MAX_ORDER_PRODUCTS = 20;
export const WINDOW_DAYS = 365;
/** The rebuild reads every paid order of a year: bounded, and the transaction is cancelled by the database if it runs longer. */
export const REFRESH_TIMEOUT = '180s';

/** One job at a time: a second worker (or a manual run) skips instead of waiting. */
const LOCK_KEY = 'product-pairs:refresh';

/**
 * Replaces the whole table in ONE transaction (readers see the old set or the new one, never half). Returns how many rows it wrote,
 * or `null` when another run holds the lock.
 */
export async function refreshProductPairs(tx: Tx): Promise<{ pairs: number } | null> {
  const lock = await tx.execute<{ ok: boolean }>(
    sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${LOCK_KEY}, 0)) AS ok`,
  );
  if (lock.rows[0]?.ok !== true) return null;
  // Local to this transaction: a year of orders is a big read, and a stuck run must not hold the database for long.
  await tx.execute(sql`SELECT set_config('statement_timeout', ${REFRESH_TIMEOUT}, true)`);
  await tx.execute(sql`DELETE FROM product_pairs`);
  const inserted = await tx.execute<{ n: number }>(sql`
    WITH paid AS (
      SELECT o.id FROM orders o
       WHERE o.payment_status IN ('paid', 'partially_refunded')
         AND o.status NOT IN ('cancelled', 'returned')
         AND o.created_at >= now() - make_interval(days => ${WINDOW_DAYS})
    ), lines AS (
      SELECT DISTINCT oi.order_id, oi.product_id
        FROM order_items oi
        JOIN paid ON paid.id = oi.order_id
        JOIN products pr ON pr.id = oi.product_id AND pr.is_active AND pr.kind = 'physical'
    ), sized AS (
      SELECT order_id FROM lines GROUP BY order_id HAVING count(*) BETWEEN 2 AND ${MAX_ORDER_PRODUCTS}
    ), small AS (
      SELECT l.order_id, l.product_id FROM lines l JOIN sized USING (order_id)
    ), counted AS (
      SELECT a.product_id, b.product_id AS partner_id, count(*)::int AS co_orders
        FROM small a
        JOIN small b ON b.order_id = a.order_id AND b.product_id <> a.product_id
       GROUP BY a.product_id, b.product_id
      HAVING count(*) >= ${MIN_CO_ORDERS}
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY product_id ORDER BY co_orders DESC, partner_id) AS rn FROM counted
    ), written AS (
      INSERT INTO product_pairs (product_id, partner_id, co_orders)
      SELECT product_id, partner_id, co_orders FROM ranked WHERE rn <= ${MAX_PARTNERS}
      RETURNING 1
    )
    SELECT count(*)::int AS n FROM written
  `);
  return { pairs: inserted.rows[0]?.n ?? 0 };
}

const row = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  brand: z.string(),
  base_price: z.number().int(),
  compare_at_price: z.number().int().nullable(),
  badge: z.enum(['none', 'new', 'sale', 'bestseller', 'last_units']),
  rating_avg: z.number().nullable(),
  reviews_count: z.number().int(),
});

/** The partners to show on a product page: shown products with something in stock, most co-purchased first. Empty when there are none. */
export async function listBoughtTogether(
  reader: Reader,
  input: { productId: string; locale: SiteLocale },
): Promise<ProductCardDto[]> {
  const rows = await queryRows(
    reader,
    row,
    sql`SELECT p.id, p.slug, ${localized('p', 'name', input.locale)} AS name, p.brand, p.base_price,
               p.compare_at_price, p.badge, p.rating_avg, p.reviews_count
          FROM product_pairs pp
          JOIN products p ON p.id = pp.partner_id
         WHERE pp.product_id = ${input.productId}::uuid
           AND pp.co_orders >= ${MIN_CO_ORDERS}
           AND ${visibleProduct}
           AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND ${availableVariant})
         ORDER BY pp.co_orders DESC, p.id
         LIMIT ${SHOWN_PARTNERS}`,
  );
  const images = await fetchMainImages(
    reader,
    rows.map((item) => ({ id: item.id, name: item.name })),
    input.locale,
  );
  return rows.map((item) =>
    serialize(productCardDto, {
      id: item.id,
      slug: item.slug,
      name: item.name,
      brand: item.brand,
      price: item.base_price,
      compareAtPrice: item.compare_at_price,
      badge: item.badge,
      ratingAvg: item.rating_avg,
      reviewsCount: item.reviews_count,
      inStock: true,
      image: images.get(item.id) ?? null,
    }),
  );
}
