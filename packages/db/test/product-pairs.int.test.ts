/**
 * `product_pairs` (0031) on the migrated schema: the table refuses a self pair and a zero count, a pair is unique per direction,
 * and deleting a product removes the pairs that mention it (either side).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestDatabase, type TestDatabase } from './db.ts';

let testDb: TestDatabase;
let client: pg.Client;
let category = '';

const product = async (key: string): Promise<string> =>
  (
    await client.query<{ id: string }>(
      `INSERT INTO products (sku, slug, brand, category_id, name_uk, name_en, base_price, weight_grams)
       VALUES ($1, $1, 'B', $2, 'n', 'n', 1000, 100) RETURNING id`,
      [key, category],
    )
  ).rows[0]?.id ?? '';

beforeAll(async () => {
  testDb = await createTestDatabase();
  client = new pg.Client({ connectionString: testDb.appUrl });
  await client.connect();
  category =
    (
      await client.query<{ id: string }>(
        `INSERT INTO categories (slug, name_uk, name_en) VALUES ('pairs-cat', 'k', 'k') RETURNING id`,
      )
    ).rows[0]?.id ?? '';
});
afterAll(async () => {
  await client.end();
  await testDb.drop();
});

describe('product_pairs', () => {
  it('refuses a pair with itself, a zero count and a duplicate; cascades with either product', async () => {
    const a = await product('pp-a');
    const b = await product('pp-b');
    const insert = async (x: string, y: string, n: number) =>
      await client.query(
        `INSERT INTO product_pairs (product_id, partner_id, co_orders) VALUES ($1, $2, $3)`,
        [x, y, n],
      );
    await expect(insert(a, a, 5)).rejects.toMatchObject({
      constraint: 'product_pairs_distinct',
    });
    await expect(insert(a, b, 0)).rejects.toMatchObject({
      constraint: 'product_pairs_count',
    });
    await insert(a, b, 5);
    await insert(b, a, 5);
    await expect(insert(a, b, 6)).rejects.toMatchObject({ code: '23505' });
    await client.query(`DELETE FROM products WHERE id = $1`, [b]);
    const left = await client.query(`SELECT 1 FROM product_pairs`);
    expect(left.rowCount).toBe(0);
  });
});
