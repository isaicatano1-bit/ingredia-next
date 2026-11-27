import "server-only";
import type { PoolClient } from "pg";

type Stats = {
  ingredients: number; recipes: number; "draftPurchases": number; "confirmedPurchases": number; "publishedMenuItems": number;
};

export async function readDashboard(client: PoolClient) {
  const { rows } = await client.query<Stats>(`SELECT
    (SELECT count(*)::int FROM ingredients WHERE archived_at IS NULL) AS ingredients,
    (SELECT count(*)::int FROM recipes WHERE archived_at IS NULL) AS recipes,
    (SELECT count(*)::int FROM purchases WHERE status='DRAFT') AS "draftPurchases",
    (SELECT count(*)::int FROM purchases WHERE status='CONFIRMED') AS "confirmedPurchases",
    (SELECT count(*)::int FROM menu_items WHERE is_published AND archived_at IS NULL) AS "publishedMenuItems"`);
  const confirmedSpend = await client.query<{ currencyCode: string; amount: string }>(`
    SELECT p.currency_code AS "currencyCode",sum(l.line_total)::text AS amount
    FROM purchases p JOIN purchase_lines l ON l.purchase_id=p.id
    WHERE p.status='CONFIRMED' GROUP BY p.currency_code ORDER BY p.currency_code`);
  return { ...rows[0], confirmedSpend: confirmedSpend.rows };
}
