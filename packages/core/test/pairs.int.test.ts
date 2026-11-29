/**
 * "Bought together" on real Postgres (phase 11, F): the nightly aggregate counts only paid, live, small orders of the last year,
 * keeps a pair at five co-purchases, at most twelve partners a product, replaces the table in one transaction and skips when another
 * run holds the lock; the read shows only partners the storefront shows with something in stock, most co-purchased first.
 */
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { DbHandle } from '@store/db/client';
import type { Tx } from '@store/db/types';

import {
  listBoughtTogether,
  MAX_PARTNERS,
  MIN_CO_ORDERS,
  refreshProductPairs,
  SHOWN_PARTNERS,
} from '../src/pairs/pairs.ts';
import { addProduct, seedDictionaries, type CatalogIds } from './content-fixture.ts';
import { createWorld, type TestWorld } from './fixtures.ts';
import { insertOrder } from './reports-fixture.ts';

let world: TestWorld;
let admin: DbHandle;
let ids: CatalogIds;
let seq = 0;

beforeEach(async () => {
  world = await createWorld();
  admin = world.connect(4);
  ids = await admin.db.transaction(async (tx) => await seedDictionaries(tx, '-t'));
});
afterEach(async () => {
  await world.close();
});

const product = async (stock: number | null = 5, overrides: Record<string, unknown> = {}) => {
  seq += 1;
  const key = `p${String(seq)}`;
  return await admin.db.transaction(
    async (tx) =>
      await addProduct(tx, ids, {
        key,
        categoryId: ids.categoryId,
        stock,
        product: overrides,
      }),
  );
};

interface Placed {
  products: string[];
  status?: 'pending' | 'confirmed' | 'cancelled' | 'returned';
  paid?: boolean;
  paymentStatus?: 'refunded' | 'partially_refunded';
  daysAgo?: number;
}

/** One order holding the given products, written straight into the tables. */
async function place(spec: Placed): Promise<void> {
  await admin.db.transaction(async (tx: Tx) => {
    const lines = spec.products.map(() => ({ quantity: 1, price: 1000, cost: null }));
    const created = await insertOrder(tx, {
      lines,
      status: spec.status ?? 'confirmed',
      ...(spec.paid === false ? {} : { captures: [{ at: null, amount: lines.length * 1000 }] }),
      ...(spec.daysAgo === undefined
        ? {}
        : { createdAt: new Date(Date.now() - spec.daysAgo * 86_400_000).toISOString() }),
    });
    for (const [index, productId] of spec.products.entries()) {
      await tx.execute(
        sql`UPDATE order_items SET product_id = ${productId}::uuid WHERE id = ${created.lineIds[index] ?? ''}::uuid`,
      );
    }
    if (spec.paymentStatus !== undefined) {
      await tx.execute(
        sql`UPDATE orders SET payment_status = ${spec.paymentStatus} WHERE id = ${created.orderId}::uuid`,
      );
    }
  });
}
const times = async (count: number, spec: Placed) => {
  for (let i = 0; i < count; i += 1) await place(spec);
};
const refresh = async () => await admin.db.transaction(async (tx) => await refreshProductPairs(tx));
const stored = async () =>
  (
    await admin.db.execute<{ product_id: string; partner_id: string; co_orders: number }>(
      sql`SELECT product_id, partner_id, co_orders FROM product_pairs ORDER BY product_id, partner_id`,
    )
  ).rows;

describe('the nightly aggregate', () => {
  it('a pair is stored, in both directions, from five paid orders and not from four', async () => {
    const a = await product();
    const b = await product();
    const c = await product();
    await times(MIN_CO_ORDERS, { products: [a, b] });
    await times(MIN_CO_ORDERS - 1, { products: [a, c] });
    expect(await refresh()).toEqual({ pairs: 2 });
    const rows = await stored();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => [r.product_id, r.partner_id, r.co_orders]).sort()).toEqual(
      [
        [a, b, MIN_CO_ORDERS],
        [b, a, MIN_CO_ORDERS],
      ].sort(),
    );
  });

  it('unpaid, cancelled, returned, refunded, old and bulk orders do not count', async () => {
    const a = await product();
    const b = await product();
    const bulk = await Promise.all(Array.from({ length: 19 }, () => product(null)));
    await times(MIN_CO_ORDERS - 1, { products: [a, b] });
    await place({ products: [a, b], paid: false });
    await place({ products: [a, b], status: 'cancelled' });
    await place({ products: [a, b], status: 'returned' });
    await place({ products: [a, b], paymentStatus: 'refunded' });
    await place({ products: [a, b], daysAgo: 400 });
    // 21 distinct products in one order: a bulk order says nothing about "together".
    await times(MIN_CO_ORDERS, {
      products: [a, b, ...bulk, await product(null), await product(null)],
    });
    await refresh();
    expect(await stored()).toEqual([]);
    // One more real order tips it over, and a partly refunded order counts as paid.
    await place({ products: [a, b], paymentStatus: 'partially_refunded' });
    await refresh();
    expect((await stored()).map((r) => r.co_orders)).toEqual([MIN_CO_ORDERS, MIN_CO_ORDERS]);
  });

  it('a product keeps at most twelve partners, the most co-purchased first', async () => {
    const hub = await product();
    const partners: string[] = [];
    for (let i = 0; i < MAX_PARTNERS + 2; i += 1) {
      const partner = await product(null);
      partners.push(partner);
      // The first partner is bought together most often, the last two least.
      await times(MIN_CO_ORDERS + (i === 0 ? 3 : 0), { products: [hub, partner] });
    }
    await refresh();
    const ofHub = (await stored()).filter((r) => r.product_id === hub);
    expect(ofHub).toHaveLength(MAX_PARTNERS);
    expect(ofHub.find((r) => r.partner_id === partners[0])?.co_orders).toBe(MIN_CO_ORDERS + 3);
  });

  it('the whole table is replaced: a pair that no longer qualifies disappears', async () => {
    const a = await product();
    const b = await product();
    await times(MIN_CO_ORDERS, { products: [a, b] });
    await refresh();
    expect(await stored()).toHaveLength(2);
    await admin.db.execute(sql`UPDATE orders SET status = 'cancelled'`);
    expect(await refresh()).toEqual({ pairs: 0 });
    expect(await stored()).toEqual([]);
  });

  it('a second run skips while another holds the lock, and leaves the table alone', async () => {
    const a = await product();
    const b = await product();
    await times(MIN_CO_ORDERS, { products: [a, b] });
    await refresh();
    const other = world.connect(1);
    const holder = await other.pool.connect();
    try {
      await holder.query(`SELECT pg_advisory_lock(hashtextextended('product-pairs:refresh', 0))`);
      expect(await refresh()).toBeNull();
      expect(await stored()).toHaveLength(2);
    } finally {
      await holder.query(`SELECT pg_advisory_unlock_all()`);
      holder.release();
    }
  });
});

describe('the read', () => {
  it('shows shown partners with stock, most co-purchased first, at most four, and needs five co-purchases', async () => {
    const main = await product();
    const best = await product();
    const second = await product();
    const soldOut = await product(0);
    const hidden = await product(5, { isActive: false });
    const thin = await product();
    const extras = await Promise.all([product(), product(), product()]);
    await times(MIN_CO_ORDERS + 4, { products: [main, best] });
    await times(MIN_CO_ORDERS + 2, { products: [main, second] });
    // Sold out and hidden partners rank ABOVE the plain ones, so only the filters keep them out of the top four.
    await times(MIN_CO_ORDERS + 3, { products: [main, soldOut] });
    await times(MIN_CO_ORDERS + 1, { products: [main, hidden] });
    for (const partner of extras) await times(MIN_CO_ORDERS, { products: [main, partner] });
    await times(MIN_CO_ORDERS, { products: [main, thin] });
    await refresh();
    // The table holds a thin row too (written by hand, as an older job version could have): the read still wants five.
    await admin.db.execute(
      sql`UPDATE product_pairs SET co_orders = ${MIN_CO_ORDERS - 1} WHERE product_id = ${main}::uuid AND partner_id = ${thin}::uuid`,
    );
    const cards = await listBoughtTogether(admin.db, { productId: main, locale: 'uk' });
    const shown = cards.map((card) => card.id);
    expect(shown).toHaveLength(SHOWN_PARTNERS);
    expect(shown.slice(0, 2)).toEqual([best, second]);
    expect(shown).not.toContain(soldOut);
    expect(shown).not.toContain(hidden);
    expect(shown).not.toContain(thin);
    expect(cards.every((card) => card.inStock)).toBe(true);
    expect(await listBoughtTogether(admin.db, { productId: soldOut, locale: 'en' })).toHaveLength(
      1,
    );
  });

  it('a product with no pairs gets an empty list', async () => {
    const lone = await product();
    expect(await listBoughtTogether(admin.db, { productId: lone, locale: 'uk' })).toEqual([]);
  });
});
