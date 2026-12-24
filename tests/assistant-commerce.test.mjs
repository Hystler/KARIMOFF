import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { summarizeTrade } = loadTypeScript("src/lib/analytics/trade-math.ts");
const input = { scope: { role: "admin", locationIds: null }, filters: { location: null } };
const ledger = {
  channel: "web",
  sales: 2,
  revenue: 900,
  refunds: 100,
  returned: 1,
  discounts: 100,
  discounted: 1,
  discountKnown: 2,
  itemRevenue: 800,
  covered: 800,
  cost: 200,
  turnover: 1000,
  costed: 1000,
  estimated: 0,
  missing: 0,
  deliveryFees: 100,
  deliveries: 1
};

function fixture({ rows = [], channels = [ledger], expenses = null } = {}) {
  return loadTypeScript("src/lib/analytics/assistant-commerce.ts", {
    "server-only": {},
    "./menu-report": { loadMenu: async () => ({ rows }) },
    "./trade": {
      financialInputs: async () => ({ channels, totals: summarizeTrade(channels), expenses }),
      loadTrade: async () => channels
    }
  });
}

test("a category weights unit profit by sales, retaining refunds in period totals", async () => {
  const rows = [
    {
      key: "a",
      category: "Чай",
      name: "А",
      revenue: 200,
      sold: 3,
      saleRevenue: 300,
      profit: 120,
      unitProfit: 60
    },
    {
      key: "b",
      category: "Чай",
      name: "Б",
      revenue: 200,
      sold: 1,
      saleRevenue: 200,
      profit: 100,
      unitProfit: 100
    },
    {
      key: "c",
      category: "Чай",
      name: "В",
      revenue: -100,
      sold: 0,
      saleRevenue: null,
      profit: -40,
      unitProfit: null
    }
  ];
  const { loadCommerce } = fixture({ rows });
  const [category] = (await loadCommerce("categories", input)).rows;
  assert.equal(category.values.profit, 180);
  assert.equal(category.values.margin, 60);
  assert.equal(category.values.unitProfit, 70);
  assert.equal(category.values.unitCost, 55);
  rows[2].profit = null;
  const [partial] = (await loadCommerce("categories", input)).rows;
  assert.equal(partial.values.profit, null);
  assert.equal(partial.values.unitProfit, 70);
});

test("network income reconciles delivery once and distinguishes unavailable expenses from zero", async () => {
  const expenses = { rent: 100, taxPercent: 10, acquiringWebPercent: 2 };
  const { loadCommerce, commerce } = fixture({ expenses });
  const [row] = (await loadCommerce("finance", input)).rows;
  assert.deepEqual(Object.keys(row.values).sort(), Object.keys(commerce.finance.measures).sort());
  assert.equal(row.values.averageCheck, 500);
  assert.equal(row.values.profit, 600);
  assert.equal(row.values.operating, 492);
  assert.equal(row.values.expenses, 208);
  const [unconfigured] = (await fixture().loadCommerce("finance", input)).rows;
  assert.equal(unconfigured.values.operating, null);
  assert.equal(unconfigured.values.profit, 600);
});

test("location ratios use all channels and incomplete coverage never becomes a full total", async () => {
  const point = { locationId: "1", locationName: "Центр" };
  const channels = [
    { ...ledger, ...point },
    { ...ledger, ...point, channel: "pos_evotor", sales: 3, discountKnown: 1, missing: 1, costed: 500 }
  ];
  const { loadCommerce } = fixture({ channels });
  const { rows } = await loadCommerce("locations", input);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].values.averageCheck, 400);
  assert.equal(rows[0].values.discounts, null);
  assert.equal(rows[0].values.profit, null);
  assert.equal(rows[0].values.coverage, 75);
});

test("restricted scopes are refused before data access", async () => {
  const { loadCommerce } = fixture();
  for (const scope of [
    { role: "manager", locationIds: null },
    { role: "admin", locationIds: [] }
  ])
    await assert.rejects(loadCommerce("finance", { scope }), /denied/);
  await assert.rejects(loadCommerce("finance", { ...input, filters: { location: "1" } }), /denied/);
});
