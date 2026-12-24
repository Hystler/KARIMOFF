import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const ingredientId = "af6b102a-5777-4b32-952e-adb3cc2dda8e";
const productId = "76a07f7f-d415-403e-9127-9eddb709de32";
const lineId = "924e4229-2653-4603-8ef2-8be28e4780bb";

function form(fields) {
  const result = new FormData();
  for (const [key, value] of Object.entries(fields)) result.set(key, String(value));
  return result;
}

function actions(file, unit = "pcs") {
  const writes = [];
  const database = {
    from(table) {
      const where = {};
      const builder = {
        eq(key, value) { where[key] = value; return builder; },
        select() { return builder; },
        update(values) { writes.push({ table, where, values }); return builder; },
        insert(values) { writes.push({ table, where, values }); return builder; },
        maybeSingle() { return { data: table === "ingredients" ? { id: ingredientId, unit } : { id: lineId }, error: null }; }
      };
      return builder;
    }
  };
  return {
    writes,
    ...loadTypeScript(file, {
      "zod": { z },
      "next/cache": { revalidatePath() {}, updateTag() {} },
      "next/navigation": { redirect(path) { throw new Error(`Unexpected redirect: ${path}`); } },
      "@/lib/admin-auth": { isAdminAuthenticated: async () => true, getAdminActorHash: () => "qa" },
      "@/lib/audit": { writeAuditLog: async () => {} },
      "@/lib/database/server": { createDatabaseServerClient: () => database },
      "@/lib/format": loadTypeScript("src/lib/format.ts"),
      "@/lib/production-calculations": loadTypeScript("src/lib/production-calculations.ts"),
      "@/lib/ingredient-schema": loadTypeScript("src/lib/ingredient-schema.ts", { "zod": { z } })
    })
  };
}

test("editing waste with stale form prices updates waste only", async () => {
  const { writes, updateIngredientPriceAction } = actions("src/app/admin/ingredients/actions.ts");
  const saved = await updateIngredientPriceAction(form({
    id: ingredientId, waste_changed: 1, waste_percent: 21,
    package_size: 10, package_price: 2000, cost_per_unit: 200
  }));
  assert.equal(saved.ok, true);
  assert.deepEqual(writes.map(({ values }) => values), [{ waste_percent: 21 }]);
});

test("saving a package price keeps the decimal price and removes floating-point tails from cost", async () => {
  const { writes, updateIngredientPriceAction } = actions("src/app/admin/ingredients/actions.ts");
  const saved = await updateIngredientPriceAction(form({
    id: ingredientId, prices_changed: 1, package_size: 36, package_price: 570.96, waste_percent: 20
  }));
  assert.equal(saved.ok, true);
  assert.deepEqual(writes.map(({ values }) => values), [{ package_size: 36, package_price: 570.96, cost_per_unit: 15.86 }]);
});

test("composition refuses incompatible units before mutation and converts both base and extra quantities", async () => {
  const pieces = actions("src/app/admin/products/composition-actions.ts");
  const payload = { id: lineId, product_id: productId, ingredient_id: ingredientId, quantity: 2, unit: "g" };
  const mismatch = await pieces.updateProductIngredientAction(form(payload));
  assert.equal(mismatch.ok, false);
  assert.equal(pieces.writes.length, 0);

  const grams = actions("src/app/admin/products/composition-actions.ts", "g");
  const saved = await grams.updateProductIngredientAction(form({
    ...payload, quantity: 0.12, unit: "kg", is_extra_available: "on", extra_quantity: 0.025
  }));
  assert.equal(saved.ok, true);
  assert.equal(grams.writes[0].values.unit, "g");
  assert.equal(grams.writes[0].values.quantity, 120);
  assert.equal(grams.writes[0].values.extra_quantity, 25);
  assert.deepEqual(grams.writes[0].where, { id: lineId, product_id: productId });
});

test("an empty station is stored as null when adding or updating a recipe line", async () => {
  const { writes, addProductIngredientAction, updateProductIngredientAction } = actions("src/app/admin/products/composition-actions.ts");
  const data = form({ id: lineId, product_id: productId, ingredient_id: ingredientId, quantity: 2, unit: "pcs", station: "" });
  assert.equal((await addProductIngredientAction(data)).ok, true);
  assert.equal((await updateProductIngredientAction(data)).ok, true);
  assert.deepEqual(writes.map(({ values }) => values.station), [null, null]);
});
