import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postgres from "postgres";
import ts from "typescript";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { getSaleFoodCostSql, SALE_FOOD_COST_JOIN } = loadTypeScript("src/lib/analytics/sale-food-cost.ts");
const { foodCostCoveragePercent } = loadTypeScript("src/lib/analytics/metrics.ts");

async function dashboardQueries(foodCostBasis = "current") {
  const captured = [];
  const exports = {};
  const source = readFileSync("src/lib/analytics/dashboard.ts", "utf8")
    + "\nexport { getFoodCostMetricRow, getProductRows };";
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const imports = {
    "next/cache": { unstable_cache: (fn) => fn },
    "@/lib/postgres/server": { getPostgresSql: () => ({ unsafe: async (text) => {
      captured.push(text);
      return [];
    } }) },
    "./sale-food-cost": { getSaleFoodCostSql },
    "./categories": { analyticsCategorySql: () => "i.category" },
    "./query": {
      buildSalesWhere: () => ({ text: "true", values: [] }),
      buildItemWhere: () => ({ text: "true", values: [] }),
      offsetPlaceholders: (text) => text
    }
  };
  new Function("require", "exports", compiled)((name) => imports[name] ?? {}, exports);
  await exports.getFoodCostMetricRow({ foodCostBasis }, {}, {});
  await exports.getProductRows({ foodCostBasis }, {}, {});
  return captured;
}

test("both dashboard cost aggregates resolve each canonical item before multiplying net quantity", async () => {
  const queries = await dashboardQueries();
  assert.equal(queries.length, 2);
  for (const query of queries) {
    assert.ok(query.includes(SALE_FOOD_COST_JOIN));
    assert.match(query, /sum\(i\.net_quantity \* product_cost\.unit_food_cost\)/);
    assert.match(query, /coalesce\(product_cost\.is_complete, false\)/);
    assert.doesNotMatch(query, /i\.product_id is not null and coalesce\(product_cost\.is_complete, false\)/);
    assert.match(query, /canonical_analytics_sales s on s\.sale_id = i\.sale_id/);
  }
  assert.match(queries[0], /sum\(abs\(i\.net_revenue\)\)/);
  assert.match(queries[0], /sum\(abs\(i\.net_revenue\)\) filter \([\s\S]+?as covered_absolute_revenue/);
  assert.match(queries[1], /sum\(i\.net_revenue\)/);
});

test("historical dashboard queries resolve frozen records with explicit estimate provenance", async () => {
  const queries = await dashboardQueries("historical");
  for (const query of queries) assert.ok(query.includes(getSaleFoodCostSql("historical").join));
  assert.match(queries[0], /product_cost\.cost_basis = 'estimate'/);
});

test("fully costed sales and returns retain 100% coverage without cancelling turnover", () => {
  // A costed sale of 1000 and a costed return of 20 used to appear as 96.08%.
  assert.equal(foodCostCoveragePercent(1020, 1020), 100);
  assert.equal(foodCostCoveragePercent(1000, 1020), 1000 / 1020 * 100);
  assert.equal(foodCostCoveragePercent(0, 0), 0);
});

test("native snapshots use canonical item provenance and do not apply current waste twice", () => {
  assert.match(SALE_FOOD_COST_JOIN, /usage\.order_item_id = i\.source_record_id/);
  assert.match(SALE_FOOD_COST_JOIN, /i\.source = 'web'/);
  assert.match(SALE_FOOD_COST_JOIN, /sum\(usage\.quantity_per_item \* ingredient\.cost_per_unit\)/);
  assert.doesNotMatch(SALE_FOOD_COST_JOIN, /split_part|substring|s\.source\b/);
  assert.match(SALE_FOOD_COST_JOIN, /when i\.source = 'web' then\s+case when snapshot_cost\.is_complete then snapshot_cost\.unit_food_cost end/);
  assert.doesNotMatch(SALE_FOOD_COST_JOIN, /coalesce\(snapshot_cost\.unit_food_cost/);
});

test("Evotor variants require store/SKU identity and receipt proof, not name/price guesses", () => {
  assert.match(SALE_FOOD_COST_JOIN, /cost_identity\.sku = cost_receipt_item\.evotor_product_id/);
  assert.match(SALE_FOOD_COST_JOIN, /cost_identity\.store_id = cost_store\.evotor_store_id/);
  assert.doesNotMatch(SALE_FOOD_COST_JOIN, /regexp_match|like '%'|limit 1/i);
});

const fixtures = {
  ingredients: [
    { id: "portion-piece", name: "Порция", cost_per_unit: 14.4, waste_percent: 0, unit: "pcs" },
    { id: "piece", name: "Ингредиент", cost_per_unit: 10, waste_percent: 20, unit: "pcs" },
    { id: "extra", name: "Добавка", cost_per_unit: 4, waste_percent: 0, unit: "pcs" },
    { id: "zero-price", name: "Нулевая цена", cost_per_unit: 0, waste_percent: 0, unit: "pcs" },
    { id: "null-price", name: "Нет цены", cost_per_unit: null, waste_percent: 0, unit: "pcs" },
    { id: "chicken", name: "Курица", cost_per_unit: 1, waste_percent: 0, unit: "g" },
    { id: "beef", name: "Говядина", cost_per_unit: 2, waste_percent: 0, unit: "g" },
    { id: "pork-sausage", name: "Колбаска свиная", cost_per_unit: 50, waste_percent: 0, unit: "pcs" },
    { id: "chicken-sausage", name: "Колбаска куриная", cost_per_unit: 50, waste_percent: 0, unit: "pcs" },
    { id: "beef-sausage", name: "Колбаска говяжья", cost_per_unit: 76, waste_percent: 0, unit: "pcs" }
  ],
  recipes: [
    { product_id: "actual-portion", ingredient_id: "portion-piece", quantity: 6, unit: "pcs" },
    { product_id: "portion", ingredient_id: "piece", quantity: 6, unit: "pcs" },
    { product_id: "plain", ingredient_id: "piece", quantity: 6, unit: "pcs" },
    { product_id: "changed-recipe", ingredient_id: "piece", quantity: 999, unit: "pcs" },
    { product_id: "retired-portion", ingredient_id: "piece", quantity: 6, unit: "pcs" },
    { product_id: "broken-recipe", ingredient_id: "piece", quantity: 6, unit: "pcs" },
    { product_id: "broken-recipe", ingredient_id: "missing", quantity: 2, unit: "pcs" },
    { product_id: "null-price-recipe", ingredient_id: "piece", quantity: 6, unit: "pcs" },
    { product_id: "null-price-recipe", ingredient_id: "null-price", quantity: 2, unit: "pcs" },
    { product_id: "box", ingredient_id: "chicken", quantity: 90, unit: "g" },
    { product_id: "hotdog", ingredient_id: "pork-sausage", quantity: 1, unit: "pcs" }
  ],
  groups: [
    { id: "actual-portion-group", product_id: "actual-portion", name: "Размер порции", is_active: true },
    { id: "portion-group", product_id: "portion", name: "Размер порции", is_active: true },
    { id: "retired-portion-group", product_id: "retired-portion", name: "Размер порции", is_active: false },
    { id: "box-filling-group", product_id: "box", name: "Начинка", is_active: true },
    { id: "hotdog-sausage-group", product_id: "hotdog", name: "Колбаска", is_active: true }
  ],
  options: [
    { id: "portion-six", group_id: "portion-group", modifier_type: "replace", ingredient_id: "piece", replacement_ingredient_id: "piece", quantity_delta: 6, unit: "pcs", is_active: true, sort_order: 0 },
    { id: "portion-twelve", group_id: "portion-group", modifier_type: "replace", ingredient_id: "piece", replacement_ingredient_id: "piece", quantity_delta: 12, unit: "pcs", is_active: true, sort_order: 1 },
    { id: "box-beef", group_id: "box-filling-group", modifier_type: "replace", ingredient_id: "chicken", replacement_ingredient_id: "beef", quantity_delta: 90, unit: "g", is_active: true, sort_order: 1 },
    { id: "hotdog-pork", group_id: "hotdog-sausage-group", modifier_type: "replace", ingredient_id: "pork-sausage", replacement_ingredient_id: "pork-sausage", quantity_delta: 1, unit: "pcs", is_active: true, sort_order: 0 },
    { id: "hotdog-chicken", group_id: "hotdog-sausage-group", modifier_type: "replace", ingredient_id: "pork-sausage", replacement_ingredient_id: "chicken-sausage", quantity_delta: 1, unit: "pcs", is_active: true, sort_order: 1 },
    { id: "hotdog-beef", group_id: "hotdog-sausage-group", modifier_type: "replace", ingredient_id: "pork-sausage", replacement_ingredient_id: "beef-sausage", quantity_delta: 1, unit: "pcs", is_active: true, sort_order: 2 }
  ],
  usage: [],
  items: [],
  sales: []
};

function item(name, {
  source = "web", product = "portion", netQuantity = 2, snapshot,
  mapping = source === "web" ? "native" : "confirmed", channel = source,
  sourceRecord = name
} = {}) {
  fixtures.items.push({
    sale_id: name, sale_item_id: name, source_record_id: sourceRecord,
    source, source_product_id: product, external_source_id: name,
    product_id: product, product_name: name, category: "Fixture", mapping_status: mapping,
    net_quantity: netQuantity, net_revenue: netQuantity * 100
  });
  fixtures.sales.push({ sale_id: name, source: channel, sale_count_eligible: true });
  for (const [ingredient_id, quantity_per_item, unit = "pcs"] of snapshot ?? []) {
    fixtures.usage.push({ order_item_id: sourceRecord, ingredient_id, quantity_per_item, unit });
  }
}

item("six", { snapshot: [["piece", 7.5]] });
item("twelve", { snapshot: [["piece", 15]] });
item("extras", { netQuantity: 3, snapshot: [["piece", 15], ["extra", 2]] });
item("removal", { netQuantity: 1, snapshot: [["extra", 2]] });
item("changed-recipe", { product: "changed-recipe", snapshot: [["piece", 15]] });
item("native-pos", { channel: "pos_evotor", snapshot: [["piece", 15]] });
item("missing-configured");
item("missing-legacy", { product: "plain" });
item("missing-ingredient", { snapshot: [["piece", 15], ["missing", 2]] });
item("unit-mismatch", { snapshot: [["piece", 15, "g"]] });
item("zero-price", { snapshot: [["piece", 15], ["zero-price", 2]] });
item("null-price", { snapshot: [["piece", 15], ["null-price", 2]] });
item("negative-usage", { snapshot: [["piece", -1]] });
item("zero-usage", { snapshot: [["piece", 0]] });
item("refunded-native", { netQuantity: 0, snapshot: [["piece", 15]] });
item("evotor-plain", { source: "pos_evotor", product: "plain" });
item("evotor-return", { source: "pos_evotor", product: "plain", netQuantity: -2 });
item("evotor-portion", { source: "pos_evotor" });
item("Snack 6 шт.", { source: "pos_evotor", product: "portion", netQuantity: 1 });
item("Айдахо Бокс с говядиной", { source: "pos_evotor", product: "box", netQuantity: 1 });
item("Хот-дог Датский Курица", { source: "pos_evotor", product: "hotdog", netQuantity: 1 });
item("Хот-дог Датский Говядина", { source: "pos_evotor", product: "hotdog", netQuantity: 1 });
item("evotor-retired-portion", { source: "pos_evotor", product: "retired-portion" });
item("evotor-unconfirmed", { source: "pos_evotor", product: "plain", mapping: "suggested" });
item("evotor-broken-recipe", { source: "pos_evotor", product: "broken-recipe" });
item("evotor-null-price", { source: "pos_evotor", product: "null-price-recipe" });
item("evotor-id-collision", { source: "pos_evotor", product: "plain", sourceRecord: "twelve" });
item("unmapped", { source: "pos_evotor", product: null, mapping: "unmapped" });
item("portion-six", { product: "actual-portion", netQuantity: 1, snapshot: [["portion-piece", 6]] });
item("portion-twelve", { product: "actual-portion", netQuantity: 1, snapshot: [["portion-piece", 12]] });

const expectedCosts = {
  six: 150, twelve: 300, extras: 474, removal: 8, "changed-recipe": 300,
  "native-pos": 300, "zero-usage": 0, "refunded-native": 0,
  "evotor-plain": 150, "evotor-return": -150, "evotor-id-collision": 150,
  "portion-six": 86.4, "portion-twelve": 172.8
};

const fixtureCtes = `
  fixture_ingredients as (
    select * from jsonb_to_recordset($1::text::jsonb)
      as x(id text, name text, cost_per_unit numeric, waste_percent numeric, unit text)
  ), fixture_recipes as (
    select * from jsonb_to_recordset($2::text::jsonb)
      as x(product_id text, ingredient_id text, quantity numeric, unit text)
  ), fixture_groups as (
    select * from jsonb_to_recordset($3::text::jsonb)
      as x(id text, product_id text, name text, is_active boolean)
  ), fixture_options as (
    select * from jsonb_to_recordset($4::text::jsonb)
      as x(id text, group_id text, modifier_type text, ingredient_id text, replacement_ingredient_id text,
        quantity_delta numeric, unit text, is_active boolean, sort_order integer)
  ), fixture_usage as (
    select * from jsonb_to_recordset($5::text::jsonb)
      as x(order_item_id text, ingredient_id text, quantity_per_item numeric, unit text)
  ), fixture_items as (
    select * from jsonb_to_recordset($6::text::jsonb) as x(
      sale_id text, sale_item_id text, source_record_id text, source text,
      source_product_id text, external_source_id text, product_id text,
      product_name text, category text, mapping_status text, net_quantity numeric, net_revenue numeric
    )
  ), fixture_sales as (
    select * from jsonb_to_recordset($7::text::jsonb)
      as x(sale_id text, source text, sale_count_eligible boolean)
  ), fixture_receipt_items as (
    select null::text id, null::text receipt_id, null::text evotor_product_id,
      null::text name, null::jsonb raw_metadata where false
  ), fixture_receipts as (
    select null::text id, null::text store_id, null::timestamptz closed_at where false
  ), fixture_stores as (
    select null::text id, null::text evotor_store_id where false
  ), fixture_products as (
    select null::text id, null::text slug where false
  )
`;

function fixtureQuery(query) {
  const tables = {
    product_ingredients: "fixture_recipes", ingredients: "fixture_ingredients",
    product_modifier_groups: "fixture_groups", product_modifier_options: "fixture_options",
    order_item_ingredient_usage: "fixture_usage",
    analytics_sale_items: "fixture_items", canonical_analytics_sales: "fixture_sales",
    evotor_receipt_items: "fixture_receipt_items", evotor_receipts: "fixture_receipts",
    evotor_stores: "fixture_stores", products: "fixture_products"
  };
  assert.match(query.trimStart(), /^with /);
  let result = `with ${fixtureCtes}, ${query.trimStart().slice(5)}`;
  for (const [table, fixture] of Object.entries(tables)) result = result.replaceAll(`public.${table}`, fixture);
  result = result.replaceAll('ingredient_id uuid', 'ingredient_id text');
  assert.doesNotMatch(result, /public\.|\b(insert|update|delete|create|drop|alter)\b/i);
  return result;
}

test("synthetic SQL replaces every application table and contains no writes", async () => {
  for (const query of await dashboardQueries()) fixtureQuery(query);
});

test("PostgreSQL: portions, extras, removals, unknown coverage and canonical source isolation", {
  skip: !process.env.FOOD_COST_TEST_DATABASE_URL && "Set FOOD_COST_TEST_DATABASE_URL after disposable local PG is ready"
}, async () => {
  const url = new URL(process.env.FOOD_COST_TEST_DATABASE_URL);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname), "Only local fixture PG is allowed");
  const socket = process.env.FOOD_COST_TEST_DATABASE_SOCKET;
  if (socket) assert.ok(socket.startsWith("/"), "Expected a local Unix socket directory");
  const sql = postgres(url.href, { max: 1, connect_timeout: 5, ...(socket ? { host: socket } : {}) });
  let connection;
  try {
    connection = await sql.reserve();
    await connection.unsafe("begin read only");
    const queries = await dashboardQueries();
    // Check the migrated schema without executing a query against application rows.
    for (const query of queries) await connection.unsafe(`explain ${query}`);
    const values = [fixtures.ingredients, fixtures.recipes, fixtures.groups, fixtures.options, fixtures.usage, fixtures.items, fixtures.sales].map(JSON.stringify);
    const [metric] = await connection.unsafe(fixtureQuery(queries[0]), values);
    const products = await connection.unsafe(fixtureQuery(queries[1]), values);
    assert.equal(products.length, fixtures.items.length);
    for (const row of products) {
      const complete = Object.hasOwn(expectedCosts, row.product_name);
      assert.equal(row.food_cost_complete, complete, row.product_name);
      assert.equal(Number(row.food_cost), expectedCosts[row.product_name] ?? 0, row.product_name);
      const original = fixtures.items.find((item) => item.product_name === row.product_name);
      assert.equal(Number(row.quantity), original.net_quantity, row.product_name);
      assert.equal(Number(row.revenue), original.net_revenue, row.product_name);
    }
    assert.equal(Number(metric.covered_item_rows), Object.keys(expectedCosts).length);
    assert.ok(Math.abs(Number(metric.food_cost) - Object.values(expectedCosts).reduce((sum, cost) => sum + cost, 0)) < 0.000001);
    assert.equal(Number(metric.covered_revenue), fixtures.items.filter((item) => Object.hasOwn(expectedCosts, item.product_name))
      .reduce((sum, item) => sum + item.net_revenue, 0));
    assert.equal(Number(metric.total_revenue), fixtures.items.reduce((sum, item) => sum + Math.abs(item.net_revenue), 0));
    assert.equal(Number(metric.covered_absolute_revenue), fixtures.items.filter((item) => Object.hasOwn(expectedCosts, item.product_name))
      .reduce((sum, item) => sum + Math.abs(item.net_revenue), 0));

    const groupedItems = fixtures.items.filter((item) => item.product_id === "actual-portion")
      .map((item) => ({ ...item, product_name: "Same product, two serving sizes" }));
    const groupedValues = [...values];
    groupedValues[5] = JSON.stringify(groupedItems);
    const [grouped] = await connection.unsafe(fixtureQuery(queries[1]), groupedValues);
    assert.equal(Number(grouped.food_cost), 259.2);
    assert.equal(Number(grouped.quantity), 2);
    assert.equal(Number(grouped.revenue), 200);
    assert.equal(Number(grouped.receipts), 2);
    assert.equal(grouped.food_cost_complete, true);

    groupedValues[4] = JSON.stringify(fixtures.usage.filter((usage) => usage.order_item_id !== "portion-twelve"));
    const [incomplete] = await connection.unsafe(fixtureQuery(queries[1]), groupedValues);
    assert.equal(incomplete.food_cost_complete, false);
    assert.equal(Number(incomplete.food_cost), 86.4);
    assert.equal(Number(incomplete.covered_revenue), 100);
    assert.equal(Number(incomplete.revenue), 200);

    groupedValues[4] = values[4];
    groupedValues[0] = JSON.stringify(fixtures.ingredients.map((ingredient) => ingredient.id === "portion-piece"
      ? { ...ingredient, cost_per_unit: 28.8 }
      : ingredient));
    const [repriced] = await connection.unsafe(fixtureQuery(queries[1]), groupedValues);
    assert.equal(Number(repriced.food_cost), 518.4);
    assert.equal(Number(repriced.quantity), 2);
    assert.equal(Number(repriced.revenue), 200);
  } finally {
    try {
      if (connection) await connection.unsafe("rollback");
    } finally {
      connection?.release();
      await sql.end();
    }
  }
});
