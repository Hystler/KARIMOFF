import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import postgres from "postgres";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { getSaleFoodCostSql } = loadTypeScript("src/lib/analytics/sale-food-cost.ts");
const { foodCostIdentityRows } = loadTypeScript("src/lib/analytics/evotor-food-cost-identities.ts");
const migration = readFileSync("database/migrations/20261223000100_freeze_analytics_cost.sql", "utf8");

test("the frozen Evotor rules match the verified current-price manifest", () => {
  const [, rules] = migration.match(/\$identity_rules\$(\[[\s\S]*?\])\$identity_rules\$/);
  assert.deepEqual(JSON.parse(rules), foodCostIdentityRows());
  assert.match(getSaleFoodCostSql().join, /analytics_sale_food_costs frozen_cost/);
  assert.match(getSaleFoodCostSql().join, /source_evidence_changed/);
  assert.doesNotMatch(getSaleFoodCostSql("current").join, /analytics_sale_food_costs/);
});

const testDatabase = process.env.FOOD_COST_HISTORY_TEST_DATABASE;

test("PostgreSQL: committed catalog dates, immutable native and POS costs, late sync, returns and legacy estimates", {
  skip: !testDatabase && "Needs a migrated disposable local PostgreSQL database via Unix socket"
}, async () => {
  assert.match(testDatabase, /^acore_cost_qa_\d+$/, "Only a disposable food-cost QA database may be used");
  assert.ok(process.env.PGHOST?.startsWith("/"), "Set PGHOST to a local Unix socket directory");
  const client = postgres({
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT),
    username: process.env.PGUSER,
    database: testDatabase,
    max: 1
  });
  const sql = await client.reserve();

  const ingredient = randomUUID();
  const extra = randomUUID();
  const product = randomUUID();
  const recipe = randomUUID();
  const connection = randomUUID();
  const store = randomUUID();
  const evotorProduct = randomUUID();
  const sku = randomUUID();

  async function clock() {
    const [row] = await sql`select clock_timestamp()::text as timestamp`;
    return row.timestamp;
  }

  async function flushDeferred() {
    // Force the same constraint triggers used at transaction commit, while keeping
    // the whole test rollback-only and exercising multiple effective catalog dates.
    await sql.unsafe("set constraints all immediate");
    await sql.unsafe("set constraints all deferred");
  }

  async function nativeOrder({ ingredientQuantity = 6, source = "pos", withUsage = true } = {}) {
    const order = randomUUID();
    const item = randomUUID();
    await sql`
      insert into public.orders(id, created_at, source, status, payment_status, kitchen_status, total,
        delivery_type, location_id, kitchen_completed_at)
      select ${order}, clock_timestamp(), ${source}, 'completed', 'paid', 'handed_out', 200,
        'pickup', location.id, clock_timestamp()
      from public.order_locations location where location.is_default limit 1
    `;
    await sql`
      insert into public.order_items(id, order_id, product_id, product_name, unit_price, quantity, line_total)
      values (${item}, ${order}, ${product}, 'Food cost test', 100, 2, 200)
    `;
    if (withUsage) {
      await sql`
        insert into public.order_item_ingredient_usage(order_item_id, ingredient_id, ingredient_name, quantity_per_item, unit)
        values (${item}, ${ingredient}, 'Ingredient test', ${ingredientQuantity}, 'pcs'),
          (${item}, ${extra}, 'Extra test', 2, 'pcs')
      `;
    }
    await flushDeferred();
    return { order, item };
  }

  async function receipt({ at = null, type = "sale", raw = {}, label = "Food cost test", itemSku = sku } = {}) {
    const parent = randomUUID();
    const item = randomUUID();
    const document = randomUUID();
    const sourceKey = randomUUID();
    const receiptAt = at ?? await clock();
    await sql`
      insert into public.evotor_documents(id, connection_id, store_id, evotor_document_id, document_type)
      values (${document}, ${connection}, ${store}, ${document}, ${type === "sale" ? "SELL" : "PAYBACK"})
    `;
    await sql`
      insert into public.evotor_receipts(id, connection_id, document_id, store_id, external_receipt_id,
        receipt_type, closed_at, subtotal, total)
      values (${parent}, ${connection}, ${document}, ${store}, ${parent}, ${type}, ${receiptAt}::text::timestamptz, 200, 200)
    `;
    await sql`
      insert into public.evotor_receipt_items(id, receipt_id, source_key, evotor_product_id,
        name, quantity, unit_price, line_total, raw_metadata)
      values (${item}, ${parent}, ${sourceKey}, ${itemSku}, ${label}, 2, 100, 200, ${sql.json(raw)})
    `;
    await flushDeferred();
    return { parent, item, sourceKey, receiptAt };
  }

  async function valuation(item, basis = "historical") {
    const { cte, join } = getSaleFoodCostSql(basis);
    const rows = await sql.unsafe(`
      with ${cte}
      select i.source, s.source as channel, i.net_quantity, product_cost.is_complete,
        product_cost.unit_food_cost, product_cost.unit_food_cost * i.net_quantity as line_cost,
        product_cost.cost_basis, product_cost.unavailable_reason
      from public.analytics_sale_items i
      join public.canonical_analytics_sales s on s.sale_id = i.sale_id
      ${join}
      where i.source_record_id = $1::uuid
    `, [item]);
    assert.equal(rows.length, 1, "Expected one canonical analytic cost row");
    return rows[0];
  }

  async function expectCost(item, { unit, basis, reason = null, line = unit * 2, channel, pricing = "historical" }) {
    const row = await valuation(item, pricing);
    assert.equal(row.cost_basis, basis);
    assert.equal(row.is_complete, unit !== null);
    assert.equal(row.unit_food_cost === null ? null : Number(row.unit_food_cost), unit);
    assert.equal(row.line_cost === null ? null : Number(row.line_cost), unit === null ? null : line);
    assert.equal(row.unavailable_reason, reason);
    if (channel) assert.equal(row.channel, channel);
    return row;
  }

  try {
    const [database] = await sql`select current_database() as name`;
    assert.equal(database.name, testDatabase);
    await sql.unsafe("begin");
    await sql.unsafe("set local role karimoff_app");
    await sql`
      insert into public.ingredients(id, name, unit, cost_per_unit, waste_percent)
      values (${ingredient}, 'Ingredient test', 'pcs', 10, 20),
        (${extra}, 'Extra test', 'pcs', 4, 0)
    `;
    await sql`
      insert into public.products(id, slug, name, category, price)
      values (${product}, ${product}, 'Food cost test', 'Fixture', 100)
    `;
    await sql`
      insert into public.product_ingredients(id, product_id, ingredient_id, unit, quantity)
      values (${recipe}, ${product}, ${ingredient}, 'pcs', 6)
    `;
    await sql`
      insert into public.evotor_connections(id, organization_key, evotor_user_id, encrypted_token, token_fingerprint, status)
      values (${connection}, ${connection}, ${connection}, 'fixture', ${connection}, 'uninstalled')
    `;
    await sql`
      insert into public.evotor_stores(id, connection_id, evotor_store_id, name)
      values (${store}, ${connection}, ${store}, 'Fixture')
    `;
    await sql`
      insert into public.evotor_products(id, connection_id, store_id, evotor_product_id, name)
      values (${evotorProduct}, ${connection}, ${store}, ${sku}, 'Food cost test')
    `;
    await sql`
      insert into public.evotor_product_mappings(evotor_product_id, karimoff_product_id, status, match_method)
      values (${evotorProduct}, ${product}, 'confirmed', 'manual')
    `;
    await flushDeferred();

    const firstNative = await nativeOrder();
    await expectCost(firstNative.item, { unit: 83, basis: "historical", channel: "pos_evotor" });
    const firstMobile = await nativeOrder({ source: "mobile" });
    await expectCost(firstMobile.item, { unit: 83, basis: "historical", channel: "mobile" });
    const firstAggregator = await nativeOrder({ source: "aggregator" });
    await expectCost(firstAggregator.item, { unit: 83, basis: "historical", channel: "aggregator" });
    const missingUsage = await nativeOrder({ withUsage: false });
    await expectCost(missingUsage.item, {
      unit: null, basis: "unavailable", reason: "native_usage_or_price_incomplete_at_sale"
    });

    const firstReceipt = await receipt();
    await expectCost(firstReceipt.item, { unit: 75, basis: "historical" });
    const [old] = await sql`select (installed_at - interval '1 day')::text as at from public.analytics_cost_history_start`;
    const oldReceipt = await receipt({ at: old.at });
    await expectCost(oldReceipt.item, { unit: 75, basis: "estimate", reason: "before_history" });

    const previousCatalogAt = await clock();
    await sql`update public.ingredients set cost_per_unit = 20, waste_percent = 50 where id = ${ingredient}`;
    await sql`update public.product_ingredients set quantity = 8 where id = ${recipe}`;
    await flushDeferred();

    const [previousPrice] = await sql`select * from public.analytics_ingredient_cost_at(${ingredient}, ${previousCatalogAt}::text::timestamptz)`;
    const [newPrice] = await sql`select * from public.analytics_ingredient_cost_at(${ingredient}, clock_timestamp())`;
    assert.equal(Number(previousPrice.cost_per_unit), 10);
    assert.equal(Number(newPrice.cost_per_unit), 20);

    await expectCost(firstNative.item, { unit: 83, basis: "historical" });
    await expectCost(firstNative.item, { unit: 158, basis: "current", pricing: "current" });
    await expectCost(firstReceipt.item, { unit: 75, basis: "historical" });
    await expectCost(firstReceipt.item, { unit: 320, basis: "current", pricing: "current" });
    await expectCost(oldReceipt.item, { unit: 320, basis: "estimate", reason: "before_history" });
    const secondNative = await nativeOrder({ ingredientQuantity: 8, source: "web" });
    await expectCost(secondNative.item, { unit: 328, basis: "historical", channel: "web" });
    const secondReceipt = await receipt();
    await expectCost(secondReceipt.item, { unit: 320, basis: "historical" });
    const returnedReceipt = await receipt({ type: "return" });
    await expectCost(returnedReceipt.item, {
      unit: 320, basis: "estimate", reason: "refund_original_unlinked", line: -640
    });
    const withExtras = await receipt({ raw: { sub_positions: [{ product_id: "unknown" }] } });
    await expectCost(withExtras.item, { unit: null, basis: "unavailable", reason: "unresolved_receipt_modifiers" });

    await sql`update public.evotor_product_mappings set status = 'rejected' where evotor_product_id = ${evotorProduct}`;
    await sql`delete from public.product_ingredients where id = ${recipe}`;
    await flushDeferred();

    const lateReceipt = await receipt({ at: previousCatalogAt });
    await expectCost(lateReceipt.item, { unit: 75, basis: "historical" });
    const unresolvedReceipt = await receipt();
    await expectCost(unresolvedReceipt.item, {
      unit: null, basis: "unavailable", reason: "mapping_not_confirmed_at_sale"
    });

    // Actual importer upserts stable receipt/source keys. A deleted and reinserted
    // line also retains the original rate, even if its internal UUID changes.
    await sql`update public.evotor_receipt_items set quantity = 3, line_total = 300 where id = ${firstReceipt.item}`;
    await flushDeferred();
    await expectCost(firstReceipt.item, { unit: 75, basis: "historical", line: 225 });
    const replacementId = randomUUID();
    await sql`delete from public.evotor_receipt_items where id = ${firstReceipt.item}`;
    await sql`
      insert into public.evotor_receipt_items(id, receipt_id, source_key, evotor_product_id, name, quantity, unit_price, line_total)
      values (${replacementId}, ${firstReceipt.parent}, ${firstReceipt.sourceKey}, ${sku}, 'Food cost test', 3, 100, 300)
    `;
    await flushDeferred();
    await expectCost(replacementId, { unit: 75, basis: "historical", line: 225 });
    await sql`update public.evotor_receipt_items set name = 'Changed receipt evidence' where id = ${replacementId}`;
    await flushDeferred();
    await expectCost(replacementId, { unit: null, basis: "unavailable", reason: "source_evidence_changed" });
    const [frozen] = await sql`
      select unit_food_cost, source_record_id from public.analytics_sale_food_costs
      where source = 'pos_evotor' and source_item_key = ${firstReceipt.sourceKey}
    `;
    assert.equal(Number(frozen.unit_food_cost), 75);
    assert.equal(frozen.source_record_id, firstReceipt.item);

    await sql`update public.orders set payment_status = 'refunded' where id = ${firstNative.order}`;
    await expectCost(firstNative.item, { unit: 83, basis: "historical", line: 0 });

    const [privileges] = await sql`
      select
        has_table_privilege(current_user, 'public.analytics_sale_food_costs', 'select') as read,
        has_table_privilege(current_user, 'public.analytics_sale_food_costs', 'update') as write,
        has_table_privilege(current_user, 'public.analytics_food_cost_catalog_history', 'insert') as append
    `;
    assert.deepEqual(privileges, { read: true, write: false, append: false });
  } finally {
    await sql.unsafe("rollback");
    sql.release();
    await client.end();
  }
});

test("PostgreSQL: all verified SKU variants retain their explicit historical composition and modifier proof", {
  skip: !testDatabase && "Needs the disposable local historical food-cost test database"
}, async () => {
  assert.match(testDatabase, /^acore_cost_qa_\d+$/);
  assert.ok(process.env.PGHOST?.startsWith("/"));
  const client = postgres({
    host: process.env.PGHOST, port: Number(process.env.PGPORT),
    username: process.env.PGUSER, database: testDatabase, max: 1
  });
  const sql = await client.reserve();
  const rules = foodCostIdentityRows();
  const connection = randomUUID();
  const store = randomUUID();
  const genericIngredient = randomUUID();
  const prices = new Map();
  const products = new Map();
  const expected = new Map();
  const modifierOptions = new Map();

  async function addIngredient(id, unit) {
    if (!prices.has(id)) {
      const originalPrice = 10 + prices.size;
      prices.set(id, originalPrice / 0.8);
      await sql`
        insert into public.ingredients(id, name, unit, cost_per_unit, waste_percent)
        values (${id}, 'SKU fixture ingredient', ${unit}, ${originalPrice}, 20)
      `;
    }
  }

  async function flushDeferred() {
    await sql.unsafe("set constraints all immediate");
    await sql.unsafe("set constraints all deferred");
  }

  async function receipt(rules, at) {
    const parent = randomUUID();
    const document = randomUUID();
    await sql`
      insert into public.evotor_documents(id, connection_id, store_id, evotor_document_id, document_type)
      values (${document}, ${connection}, ${store}, ${document}, 'SELL')
    `;
    await sql`
      insert into public.evotor_receipts(id, connection_id, document_id, store_id, external_receipt_id,
        receipt_type, closed_at, subtotal, total)
      values (${parent}, ${connection}, ${document}, ${store}, ${parent}, 'sale', ${at}::text::timestamptz, 200, 200)
    `;
    for (const rule of rules) {
      await sql`
        insert into public.evotor_receipt_items(receipt_id, source_key, evotor_product_id, name,
          quantity, unit_price, line_total, raw_metadata)
        values (${parent}, ${rule.sku}, ${rule.sku}, ${rule.names[0]}, 2, 100, 200,
          ${sql.json(rule.raw ?? {})})
      `;
    }
    await flushDeferred();
    return parent;
  }

  async function valuedLines(parent, basis) {
    const { cte, join } = getSaleFoodCostSql(basis);
    return sql.unsafe(`
      with ${cte}
      select i.source_product_id as sku, product_cost.cost_basis,
        product_cost.unit_food_cost, product_cost.unavailable_reason
      from public.analytics_sale_items i
      ${join}
      where i.sale_id = 'pos_evotor:' || $1::text
    `, [parent]);
  }

  try {
    await sql.unsafe("begin");
    await sql.unsafe("set local role karimoff_app");
    await addIngredient(genericIngredient, "pcs");
    await sql`
      insert into public.evotor_connections(id, organization_key, evotor_user_id, encrypted_token, token_fingerprint, status)
      values (${connection}, ${connection}, ${connection}, 'fixture', ${connection}, 'uninstalled')
    `;
    await sql`
      insert into public.evotor_stores(id, connection_id, evotor_store_id, name)
      values (${store}, ${connection}, ${rules[0].store_id}, 'SKU fixture')
    `;

    for (const rule of rules) {
      if (rule.ingredient_id) await addIngredient(rule.ingredient_id, rule.unit);
      if (rule.original_ingredient_id) await addIngredient(rule.original_ingredient_id, rule.unit);
      if (rule.product_slug && !products.has(rule.product_slug)) {
        const productId = randomUUID();
        products.set(rule.product_slug, productId);
        await sql`
          insert into public.products(id, slug, name, category, price)
          values (${productId}, ${rule.product_slug}, 'SKU fixture product', 'Fixture', 100)
        `;
        if (rule.kind === "recipe" || rule.kind === "replacement") {
          await sql`
            insert into public.product_ingredients(product_id, ingredient_id, quantity, unit)
            values (${productId}, ${genericIngredient}, 2, 'pcs')
          `;
        }
        if (rule.kind !== "recipe") {
          await sql`
            insert into public.product_ingredients(product_id, ingredient_id, quantity, unit)
            values (${productId}, ${rule.original_ingredient_id ?? rule.ingredient_id}, ${rule.quantity}, ${rule.unit})
          `;
        }
      }
      const productId = products.get(rule.product_slug);
      const evotorId = randomUUID();
      await sql`
        insert into public.evotor_products(id, connection_id, store_id, evotor_product_id, name)
        values (${evotorId}, ${connection}, ${store}, ${rule.sku}, ${rule.names[0]})
      `;
      if (["portion", "replacement"].includes(rule.kind)) {
        const groupId = randomUUID();
        const optionId = randomUUID();
        modifierOptions.set(rule.sku, optionId);
        await sql`
          insert into public.evotor_product_mappings(evotor_product_id, karimoff_product_id, status, match_method)
          values (${evotorId}, ${productId}, 'confirmed', 'manual')
        `;
        await sql`
          insert into public.product_modifier_groups(id, product_id, name)
          values (${groupId}, ${productId}, ${rule.kind === "portion" ? "Размер порции" : "Начинка"})
        `;
        await sql`
          insert into public.product_modifier_options(id, group_id, label, modifier_type, ingredient_id,
            replacement_ingredient_id, quantity_delta, unit)
          values (${optionId}, ${groupId}, 'Verified variant', 'replace',
            ${rule.original_ingredient_id ?? rule.ingredient_id}, ${rule.ingredient_id}, ${rule.quantity}, ${rule.unit})
        `;
      }
      const price = rule.kind === "recipe" ? prices.get(genericIngredient) * 2
        : rule.quantity * prices.get(rule.ingredient_id)
        + (rule.kind === "replacement" ? prices.get(genericIngredient) * 2 : 0);
      expected.set(rule.sku, price);
    }
    await flushDeferred();

    const [before] = await sql`select clock_timestamp()::text as at`;
    const originalReceipt = await receipt(rules, before.at);
    for (const basis of ["historical", "current"]) {
      const lines = await valuedLines(originalReceipt, basis);
      assert.equal(lines.length, expected.size);
      for (const line of lines) {
        assert.equal(line.cost_basis, basis, line.sku);
        assert.ok(Math.abs(Number(line.unit_food_cost) - expected.get(line.sku)) < 0.000001, line.sku);
      }
    }

    const rule = rules.find((entry) => entry.kind === "replacement");
    const optionId = modifierOptions.get(rule.sku);
    await sql`update public.product_modifier_options set quantity_delta = quantity_delta + 1 where id = ${optionId}`;
    await flushDeferred();
    const [after] = await sql`select clock_timestamp()::text as at`;
    const [proof] = await sql`
      select data->>'quantity_delta' as quantity, valid_from <= ${after.at}::text::timestamptz as effective,
        valid_from::text as revision_at
      from public.analytics_food_cost_catalog_history
      where kind = 'modifier_option' and entity_key = ${optionId}
      order by valid_from desc, revision_id desc limit 1
    `;
    assert.equal(Number(proof.quantity), rule.quantity + 1);
    assert.equal(proof.effective, true, `${proof.revision_at} > ${after.at}`);
    const newReceipt = await receipt([rule], after.at);
    const [newLine] = await valuedLines(newReceipt, "historical");
    assert.equal(newLine.cost_basis, "unavailable");
    assert.equal(newLine.unavailable_reason, "identity_not_proven");
    const lateReceipt = await receipt([rule], before.at);
    const [lateLine] = await valuedLines(lateReceipt, "historical");
    assert.equal(lateLine.cost_basis, "historical");
    assert.ok(Math.abs(Number(lateLine.unit_food_cost) - expected.get(rule.sku)) < 0.000001);
    const unchanged = await valuedLines(originalReceipt, "historical");
    assert.ok(unchanged.every(line => Math.abs(Number(line.unit_food_cost) - expected.get(line.sku)) < 0.000001));

    const wrongLabel = await receipt([{ ...rule, names: ["Unknown SKU label"] }], before.at);
    const [wrongLine] = await valuedLines(wrongLabel, "historical");
    assert.equal(wrongLine.cost_basis, "unavailable");
    assert.equal(wrongLine.unavailable_reason, "identity_not_proven");
  } finally {
    await sql.unsafe("rollback");
    sql.release();
    await client.end();
  }
});

test("PostgreSQL: native POS atomic order with replacement and merged extras freezes the final saved usage", {
  skip: !testDatabase && "Needs the migrated ACORE demo QA copy"
}, async () => {
  assert.match(testDatabase, /^acore_cost_qa_\d+$/);
  assert.ok(process.env.PGHOST?.startsWith("/"));
  const client = postgres({
    host: process.env.PGHOST, port: Number(process.env.PGPORT),
    username: process.env.PGUSER, database: testDatabase, max: 1
  });
  const sql = await client.reserve();
  try {
    await sql.unsafe("begin");
    await sql.unsafe("set local role karimoff_app");
    const [fixture] = await sql`
      select md5('supply:bun')::uuid as ingredient, md5('supply:roll')::uuid as extra,
        transaction_timestamp()::text as ordered_at,
        (select id from public.order_locations where is_active limit 1) as location
    `;
    // The ingredients are the deterministic test seed and already have committed
    // prices before this transaction. The real order RPC supplies the quantity snapshot.
    const [basePrice] = await sql`
      select * from public.analytics_ingredient_cost_at(${fixture.ingredient}, ${fixture.ordered_at}::text::timestamptz)
    `;
    const [extraPrice] = await sql`
      select * from public.analytics_ingredient_cost_at(${fixture.extra}, ${fixture.ordered_at}::text::timestamptz)
    `;
    const product = randomUUID();
    const group = randomUUID();
    const option = randomUUID();
    await sql`
      insert into public.products(id, slug, name, category, price, is_active)
      values (${product}, ${product}, 'Native POS cost fixture', 'Горячие закуски', 100, true)
    `;
    await sql`
      insert into public.product_ingredients(product_id, ingredient_id, quantity, unit, is_removable)
      values (${product}, ${fixture.ingredient}, 6, 'pcs', true)
    `;
    await sql`
      insert into public.product_ingredients(product_id, ingredient_id, quantity, unit,
        is_extra_available, extra_quantity, extra_price, max_extra_quantity)
      values (${product}, ${fixture.extra}, 1, 'pcs', true, 2, 5, 2)
    `;
    await sql`
      insert into public.product_modifier_groups(id, product_id, name, selection_type, min_selections, max_selections)
      values (${group}, ${product}, 'Размер порции', 'single', 1, 1)
    `;
    await sql`
      insert into public.product_modifier_options(id, group_id, label, modifier_type, ingredient_id,
        replacement_ingredient_id, quantity_delta, unit)
      values (${option}, ${group}, '12 шт.', 'replace', ${fixture.ingredient}, ${fixture.ingredient}, 12, 'pcs')
    `;
    const [order] = await sql`
      select * from public.create_pos_order_atomic(${fixture.location}::uuid, 'Food cost fixture'::text, null::text,
        ${sql.json([{ product_id: product, quantity: 2, modifier_option_ids: [option],
          extras: [{ ingredient_id: fixture.extra, quantity: 1 }] }])}::jsonb,
        ${randomUUID()}::uuid, null::uuid, 'owner'::text, 'asap'::text, null::timestamptz, true, null::uuid)
    `;
    await sql.unsafe("set constraints all immediate");
    const [snapshot] = await sql`
      select snapshot.cost_basis, snapshot.unit_food_cost, snapshot.evidence
      from public.analytics_sale_food_costs snapshot
      join public.order_items item on snapshot.source = 'web' and snapshot.source_record_id = item.id
      where item.order_id = ${order.order_id}
    `;
    const expectedBase = 12 / (1 - Number(basePrice.waste_percent) / 100);
    const expectedExtra = 3 / (1 - Number(extraPrice.waste_percent) / 100);
    const components = new Map(snapshot.evidence.usage_components.map((component) => [component.ingredient_id, component]));
    assert.equal(components.size, 2, "Base and extra usage merge once before freezing");
    assert.ok(Math.abs(Number(components.get(fixture.ingredient).quantity_per_item) - expectedBase) < 0.000001);
    assert.ok(Math.abs(Number(components.get(fixture.extra).quantity_per_item) - expectedExtra) < 0.000001);
    assert.equal(snapshot.cost_basis, "historical");
    assert.ok(Math.abs(Number(snapshot.unit_food_cost)
      - expectedBase * Number(basePrice.cost_per_unit) - expectedExtra * Number(extraPrice.cost_per_unit)) < 0.000001);
  } finally {
    await sql.unsafe("rollback");
    sql.release();
    await client.end();
  }
});
