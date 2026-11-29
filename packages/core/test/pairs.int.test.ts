/**
 * "Bought together" on real Postgres (phase 11, F): the nightly aggregate counts only paid, live, small orders of the last year,
 * keeps a pair at five co-purchases, at most twelve partners a product, replaces the table in one transaction and skips when another
 * run holds the lock; the read shows only partners the storefront shows with something in stock, most co-purchased first.
 */
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DbHandle } from '@store/db/client';
import type { Tx } from '@store/db/types';

import { listBoughtTogether, refreshProductPairs } from '../src/pairs/pairs.ts';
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

const gate = () => {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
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

describe('the nightly aggregate (literal numbers: 5 orders, 30 partners, 365 days, 2 to 20 products)', () => {
  it('a pair is stored, in both directions, from five paid orders and not from four', async () => {
    const a = await product();
    const b = await product();
    const c = await product();
    await times(5, { products: [a, b] });
    await times(4, { products: [a, c] });
    expect(await refresh()).toEqual({ pairs: 2 });
    expect((await stored()).map((r) => [r.product_id, r.partner_id, r.co_orders]).sort()).toEqual(
      [
        [a, b, 5],
        [b, a, 5],
      ].sort(),
    );
  });

  it('one order counts once even when a product is on several lines', async () => {
    const a = await product();
    const b = await product();
    // Four orders, each with the product on two lines (two variants): four co-purchases, not eight.
    await times(4, { products: [a, a, b] });
    await refresh();
    expect(await stored()).toEqual([]);
    await place({ products: [a, a, b] });
    await refresh();
    expect((await stored()).map((r) => r.co_orders)).toEqual([5, 5]);
  });

  it('unpaid, cancelled, returned, refunded and bulk orders do not count', async () => {
    const a = await product();
    const b = await product();
    await times(4, { products: [a, b] });
    await place({ products: [a, b], paid: false });
    await place({ products: [a, b], status: 'cancelled' });
    await place({ products: [a, b], status: 'returned' });
    await place({ products: [a, b], paymentStatus: 'refunded' });
    // 21 distinct products in one order: a bulk order says nothing about "together".
    const bulk: string[] = [];
    for (let i = 0; i < 19; i += 1) bulk.push(await product(null));
    await times(5, { products: [a, b, ...bulk] });
    await refresh();
    expect(await stored()).toEqual([]);
    // A partly refunded order counts as paid; exactly 20 products is still a small order.
    await place({ products: [a, b], paymentStatus: 'partially_refunded' });
    await refresh();
    expect((await stored()).map((r) => r.co_orders)).toEqual([5, 5]);
    const twenty = [a, ...bulk.slice(0, 18), b];
    expect(twenty).toHaveLength(20);
    await times(5, { products: twenty });
    await refresh();
    expect((await stored()).find((r) => r.product_id === a && r.partner_id === b)?.co_orders).toBe(
      10,
    );
  });

  it('the window is 365 days: an order 364 days old counts, one 366 days old does not', async () => {
    const a = await product();
    const b = await product();
    const c = await product();
    await times(5, { products: [a, b], daysAgo: 364 });
    await times(5, { products: [a, c], daysAgo: 366 });
    await refresh();
    const rows = await stored();
    expect(rows.some((r) => r.product_id === a && r.partner_id === b)).toBe(true);
    expect(rows.some((r) => r.partner_id === c || r.product_id === c)).toBe(false);
  });

  it('an inactive or gift card product is never a pair member, whatever the orders say', async () => {
    const a = await product();
    const good = await product();
    await times(5, { products: [a, good] });
    const hidden: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const partner = await product(5, { isActive: false });
      hidden.push(partner);
      await times(5, { products: [a, partner] });
    }
    const card = await product(null, { kind: 'gift_card', weightGrams: 0 });
    await times(5, { products: [a, card] });
    await refresh();
    const partnersOfA = (await stored()).filter((r) => r.product_id === a).map((r) => r.partner_id);
    expect(partnersOfA).toEqual([good]);
  });

  it('a product keeps at most 30 partners, the most co-purchased first, ties to the lowest id', async () => {
    const hub = await product();
    const partners: string[] = [];
    for (let i = 0; i < 32; i += 1) {
      const partner = await product(null);
      partners.push(partner);
      // The first partner is bought together most often; the other 31 tie.
      await times(i === 0 ? 8 : 5, { products: [hub, partner] });
    }
    await refresh();
    const ofHub = (await stored()).filter((r) => r.product_id === hub);
    expect(ofHub).toHaveLength(30);
    expect(ofHub.find((r) => r.partner_id === partners[0])?.co_orders).toBe(8);
    const tied = partners.slice(1).sort();
    const kept = ofHub
      .map((r) => r.partner_id)
      .filter((id) => id !== partners[0])
      .sort();
    expect(kept).toEqual(tied.slice(0, 29));
  });

  it('the whole table is replaced: a pair that no longer qualifies disappears', async () => {
    const a = await product();
    const b = await product();
    await times(5, { products: [a, b] });
    await refresh();
    expect(await stored()).toHaveLength(2);
    await admin.db.execute(sql`UPDATE orders SET status = 'cancelled'`);
    expect(await refresh()).toEqual({ pairs: 0 });
    expect(await stored()).toEqual([]);
  });

  it('the statement timeout is set for the transaction only', async () => {
    const seen = await admin.db.transaction(async (tx) => {
      await refreshProductPairs(tx);
      return (await tx.execute<{ statement_timeout: string }>(sql`SHOW statement_timeout`)).rows[0]
        ?.statement_timeout;
    });
    expect(seen).toBe('3min');
    const after = (
      await admin.db.execute<{ statement_timeout: string }>(sql`SHOW statement_timeout`)
    ).rows[0]?.statement_timeout;
    expect(after).not.toBe('3min');
  });

  it('an error after the delete and the insert of the rebuild rolls both back', async () => {
    const a = await product();
    const b = await product();
    await times(5, { products: [a, b] });
    await refresh();
    const before = await stored();
    expect(before).toHaveLength(2);
    // The rebuild is the caller's transaction: an error AFTER its delete and insert (here a later step) rolls both back.
    await expect(
      admin.db.transaction(async (tx) => {
        await refreshProductPairs(tx);
        await tx.execute(sql`UPDATE product_pairs SET co_orders = 99`);
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    expect(await stored()).toEqual(before);
  });

  it('a reader never sees an empty table while a rebuild is open, and sees the new one after the commit', async () => {
    const a = await product();
    const b = await product();
    const c = await product();
    await times(5, { products: [a, b] });
    await refresh();
    await times(5, { products: [a, c] });
    const reader = world.connect(1);
    const midway = gate();
    const rebuilding = admin.db.transaction(async (tx) => {
      await refreshProductPairs(tx);
      // Rebuilt but not committed: the reader below must still see the old, complete table.
      await midway.opened;
    });
    const count = async () =>
      (await reader.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM product_pairs`))
        .rows[0]?.n;
    await vi.waitFor(async () => {
      const inFlight = await admin.pool.query(
        `SELECT 1 FROM pg_stat_activity WHERE state = 'idle in transaction'`,
      );
      expect(inFlight.rowCount).toBeGreaterThan(0);
    });
    expect(await count()).toBe(2);
    midway.open();
    await rebuilding;
    expect(await count()).toBe(4);
  });

  it('two runs on separate connections: while one is open the other skips, then it can run', async () => {
    const a = await product();
    const b = await product();
    await times(5, { products: [a, b] });
    const other = world.connect(1);
    const midway = gate();
    const first = admin.db.transaction(async (tx) => {
      const result = await refreshProductPairs(tx);
      await midway.opened;
      return result;
    });
    await vi.waitFor(async () => {
      const locks = await other.pool.query(
        `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted`,
      );
      expect(locks.rowCount).toBeGreaterThan(0);
    });
    const second = await other.db.transaction(async (tx) => await refreshProductPairs(tx));
    expect(second).toBeNull();
    midway.open();
    expect(await first).toEqual({ pairs: 2 });
    expect(await other.db.transaction(async (tx) => await refreshProductPairs(tx))).toEqual({
      pairs: 2,
    });
    expect(await stored()).toHaveLength(2);
  });
});

describe('the read (literal numbers: 4 shown, 5 co-purchases)', () => {
  it('shows shown partners with stock, most co-purchased first, at most four', async () => {
    const main = await product();
    const best = await product();
    const second = await product();
    const soldOut = await product(0);
    const hidden = await product(5, { isActive: false });
    const extras: string[] = [];
    for (let i = 0; i < 3; i += 1) extras.push(await product());
    await times(9, { products: [main, best] });
    await times(7, { products: [main, second] });
    // Sold out and hidden partners rank ABOVE the plain ones, so only the filters keep them out of the top four.
    await times(8, { products: [main, soldOut] });
    await times(6, { products: [main, hidden] });
    for (const partner of extras) await times(5, { products: [main, partner] });
    await refresh();
    // The job already leaves a hidden product out: put its row back by hand, as a product hidden AFTER the job would be.
    await admin.db.execute(
      sql`INSERT INTO product_pairs (product_id, partner_id, co_orders) VALUES (${main}::uuid, ${hidden}::uuid, 6)
          ON CONFLICT DO NOTHING`,
    );
    const cards = await listBoughtTogether(admin.db, { productId: main, locale: 'uk' });
    const shown = cards.map((card) => card.id);
    expect(shown).toHaveLength(4);
    expect(shown.slice(0, 2)).toEqual([best, second]);
    expect(shown).not.toContain(soldOut);
    expect(shown).not.toContain(hidden);
    expect(cards.every((card) => card.inStock)).toBe(true);
    // Ties go to the lowest id: of three partners with five orders each, the two lowest fill the row.
    expect(shown.slice(2)).toEqual([...extras].sort().slice(0, 2));
  });

  it('a row with four co-purchases is never shown, one with five is', async () => {
    const main = await product();
    const partner = await product();
    await admin.db.execute(
      sql`INSERT INTO product_pairs (product_id, partner_id, co_orders) VALUES (${main}::uuid, ${partner}::uuid, 4)`,
    );
    expect(await listBoughtTogether(admin.db, { productId: main, locale: 'uk' })).toEqual([]);
    await admin.db.execute(sql`UPDATE product_pairs SET co_orders = 5`);
    expect(await listBoughtTogether(admin.db, { productId: main, locale: 'uk' })).toHaveLength(1);
  });

  it('a product with no pairs gets an empty list', async () => {
    const lone = await product();
    expect(await listBoughtTogether(admin.db, { productId: lone, locale: 'uk' })).toEqual([]);
  });
});
