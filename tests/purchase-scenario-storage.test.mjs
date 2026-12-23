import assert from "node:assert/strict";
import test from "node:test";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const ingredientId = "e1c78d33-6e5b-4ea8-8095-d0389d8bcd6b";
const location = "order:location:one";
const scope = { role: "manager", locationIds: [location], cacheKey: "manager:example" };

test("purchase scenario identity separates staff and locations and normalizes the assigned-location scope", async () => {
  let staff = { role: "manager", id: "first", legacy: false };
  const { purchaseScenarioIdentity } = loadTypeScript("src/lib/analytics/scenario-storage.ts", {
    "server-only": {}, "node:crypto": crypto,
    "@/lib/admin-auth": { getCurrentStaff: async () => staff, getAdminActorHash: () => "legacy-hash" },
    "@/lib/postgres/server": {}, "@/lib/maintenance": {}, "@/lib/staging-ui-mode": {}
  });
  const first = await purchaseScenarioIdentity(scope, location);
  assert.notEqual(first.point, (await purchaseScenarioIdentity(scope, null)).point);
  const multi = { ...scope, locationIds: [location, "order:location:two"] };
  assert.equal((await purchaseScenarioIdentity(multi, null)).point,
    (await purchaseScenarioIdentity({...multi, locationIds: [...multi.locationIds].reverse()}, null)).point);
  assert.notEqual(first.point, (await purchaseScenarioIdentity(multi, location)).point);
  staff = {...staff, id: "second"};
  const second = await purchaseScenarioIdentity(scope, location);
  assert.notEqual(first.actor, second.actor);
  assert.notEqual(first.identityKey, second.identityKey);
  await assert.rejects(purchaseScenarioIdentity({...scope, locationIds: []}, null), /access_denied/);
  staff = { role: "cashier", id: "cashier", legacy: false };
  await assert.rejects(purchaseScenarioIdentity(scope, location), /access_denied/);
});

test("purchase price action guards the origin, scope, stale user identity and validates every write", async () => {
  let staffIdentity = "identity-a", trusted = true, readOnly = false, calls = 0;
  const rows = [];
  const sql = async (strings, ...params) => {
    calls += 1;
    const query = strings.join("?");
    if (query.includes("from public.ingredients")) return [{ unit: "кг" }];
    if (query.includes("insert into public.analytics_purchase_scenarios")) {
      assert.deepEqual(params.slice(0, 3), ["actor", "point", ingredientId]);
      rows.splice(0, rows.length, { id: params[2], name: "Сыр", price: params[3], unit: params[4] });
    }
    if (query.includes("delete from public.analytics_purchase_scenarios")) {
      assert.deepEqual(params, ["actor", "point", ingredientId]);
      rows.splice(0, rows.length);
    }
    return [];
  };
  const { savePurchasePriceChange } = loadTypeScript("src/app/admin/analytics/scenarios/actions.ts", {
    "next/cache": { revalidatePath: () => {} },
    "@/lib/analytics/permissions": { getAnalyticsScope: async () => scope },
    "@/lib/analytics/dashboard": { getAnalyticsFilterOptions: async () => ({ locations: [{ value: location }] }) },
    "@/lib/analytics/scenario-storage": { purchaseScenarioIdentity: async () => ({ actor: "actor", point: "point", identityKey: staffIdentity }),
      purchaseScenarioRows: async () => [...rows] },
    "@/lib/postgres/server": { getPostgresSql: () => ({ begin: async (callback) => callback(sql) }) },
    "@/lib/security/csrf": { assertTrustedRequestOrigin: async () => { if (!trusted) throw Error("origin"); } },
    "@/lib/maintenance": { isMaintenanceMode: () => readOnly },
    "@/lib/staging-ui-mode": { isStagingUiMode: () => false }
  });
  const edit = { id: ingredientId, price: 122.5, unit: "кг" };
  assert.ok((await savePurchasePriceChange(location, staffIdentity, {...edit, price: -1})).error);
  assert.ok((await savePurchasePriceChange("order:location:other", staffIdentity, edit)).error);
  trusted = false;
  assert.ok((await savePurchasePriceChange(location, staffIdentity, edit)).error);
  trusted = true;
  readOnly = true;
  assert.ok((await savePurchasePriceChange(location, staffIdentity, edit)).error);
  readOnly = false;
  staffIdentity = "identity-b";
  assert.ok((await savePurchasePriceChange(location, "identity-a", edit)).error);
  assert.equal(calls, 0);
  const saved = await savePurchasePriceChange(location, staffIdentity, edit);
  assert.equal(saved.error, null);
  assert.deepEqual(saved.changes, [{...edit, name: "Сыр"}]);
  const removed = await savePurchasePriceChange(location, staffIdentity, {...edit, price: null});
  assert.deepEqual(removed, { changes: [], error: null });
});

test("runtime migration registers the personal storage and denies public direct access", () => {
  const name = "20261223000500_analytics_purchase_scenarios";
  const migration = readFileSync(`database/migrations/${name}.sql`, "utf8");
  const registry = readFileSync("scripts/apply-runtime-schema-migrations.mjs", "utf8");
  assert.ok(registry.includes(name));
  assert.match(migration, /primary key \(actor_key, location_key, ingredient_id\)/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on public\.analytics_purchase_scenarios from public/);
});
