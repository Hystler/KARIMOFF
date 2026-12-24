import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const input = { scope: { role: "owner", locationIds: null }, filters: { location: null } };

function setup({ sales, inventory } = {}) {
  return loadTypeScript("src/lib/analytics/assistant-breakdowns.ts", {
    "server-only": {},
    "@/lib/inventory": { getInventoryCards: inventory },
    "@/lib/postgres/server": { getPostgresSql: () => ({ unsafe: sales }) },
    "./query": { buildSalesWhere: () => ({ text: "s.analytics_at >= $1", values: ["2026-12-01"] }) },
    "./sale-food-cost": { getSaleFoodCostSql: () => ({ cte: "prices as (select 1)", join: "" }) }
  });
}

test("Breakdowns check full network scope before reading either source", async () => {
  const { breakdowns, loadBreakdown } = setup();
  for (const dataset of Object.keys(breakdowns)) {
    for (const restricted of [
      { scope: { role: "manager", locationIds: null } },
      { scope: { role: "admin", locationIds: ["1"] } },
      { filters: { location: "1" } }
    ]) {
      assert.deepEqual((await loadBreakdown(dataset, { ...input, ...restricted })).rows, []);
    }
  }
});

test("Daily sales keep return-only dates and missing costs distinct from zero", async () => {
  let calls = 0;
  const { loadBreakdown } = setup({
    sales: async (sql, args) => {
      calls++;
      assert.deepEqual(args, ["2026-12-01"]);
      assert.match(sql, /Europe\/Moscow/);
      assert.match(sql, /group by i.sale_id/);
      return [
        {
          key: "2026-12-01",
          days: 1,
          revenue: 900,
          refunds: 100,
          orders: 2,
          cost: 200,
          profit: 600,
          estimated: true
        },
        { key: "2026-12-02", days: 1, revenue: -100, refunds: 100, orders: 0, cost: null, profit: null }
      ];
    }
  });
  const { rows } = await loadBreakdown("daily", input);
  assert.equal(calls, 1);
  assert.equal(rows[0].key, "2026-12-01");
  assert.match(rows[0].name, /1 декабря 2026/);
  assert.equal(rows[0].values.averageCheck, 500);
  assert.equal(rows[0].estimated, true);
  assert.equal(rows[1].values.revenue, -100);
  assert.equal(rows[1].values.averageCheck, null);
  assert.equal(rows[1].values.profit, null);
});

test("Weekday averages use recorded dates for daily amounts and sales count for check size", async () => {
  const { loadBreakdown } = setup({
    sales: async () => [
      { key: "7", days: 2, revenue: 1200, refunds: 150, orders: 3, cost: 200, profit: 900 },
      { key: "1", days: 1, revenue: 100, refunds: 0, orders: 1, cost: null, profit: null }
    ]
  });
  const { rows } = await loadBreakdown("weekdays", input);
  assert.equal(rows[0].name, "Воскресенье");
  assert.equal(rows[0].values.averageCheck, 450);
  assert.equal(rows[0].values.ordersPerDay, 1.5);
  assert.equal(rows[0].values.revenuePerDay, 600);
  assert.equal(rows[0].values.profitPerDay, 450);
  assert.equal(rows[1].values.costPerDay, null);
  assert.equal(rows[1].values.profitPerDay, null);
});

test("Ingredient stock converts grams and millilitres separately and distinguishes absent cards and prices", async () => {
  function card(unit, quantity, price) {
    return {
      ingredient: { id: unit, name: unit, unit, cost_per_unit: price },
      item: { unit, current_quantity: quantity, min_quantity: 1000 },
      stock_value: quantity * price
    };
  }
  const cards = [
    card("g", 250, 0.2),
    card("ml", 1200, 0.3),
    card("pcs", 4, 0),
    { ...card("g", 0, 0.2), item: null }
  ];
  const { loadBreakdown, breakdowns } = setup({ inventory: async () => ({ cards }) });
  const { rows } = await loadBreakdown("inventory", input);
  assert.equal(breakdowns.inventory.period, "current");
  const [mass, volume, pieces, missing] = rows.map((row) => row.values);
  assert.equal(mass.stockValue, 50);
  assert.equal(mass.stockKg, 0.25);
  assert.equal(mass.pricePerKg, 200);
  assert.equal(mass.shortageKg, 0.75);
  assert.equal(mass.shortageValue, 150);
  assert.equal(volume.stockLiter, 1.2);
  assert.equal(volume.stockKg, null);
  assert.equal(volume.shortageLiter, 0);
  assert.equal(pieces.stockPiece, 4);
  assert.equal(pieces.stockValue, null);
  assert.equal(pieces.pricePerPiece, null);
  assert.equal(missing.stockKg, null);
  assert.equal(missing.stockValue, null);
});
