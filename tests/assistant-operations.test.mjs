import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const input = { scope: { role: "owner", locationIds: null }, filters: { location: null } };

function setup(reports = {}) {
  const read = (key) => async () => {
    assert.ok(key in reports, "Unexpected access to " + key);
    return reports[key];
  };
  return loadTypeScript("src/lib/analytics/assistant-operations.ts", {
    "server-only": {},
    "@/lib/inventory": { getInventoryCards: read("stock") },
    "./hall": { getHallDashboard: read("hall") },
    "./retention": { getRetentionDashboard: read("guests") },
    "./losses": { loadLosses: read("losses") }
  });
}

test("Network reports reject restricted roles and locations before loading", async () => {
  const { loadOperation, operations } = setup();
  for (const dataset of Object.keys(operations)) {
    for (const scope of [
      { role: "manager", locationIds: null },
      { role: "admin", locationIds: ["one"] }
    ]) {
      assert.deepEqual((await loadOperation(dataset, { ...input, scope })).rows, []);
    }
  }
});

test("Reservation rate uses bookings and preserves missing receipt coverage", async () => {
  const { loadOperation } = setup({
    hall: {
      booked: 8,
      noShows: 2,
      visits: 12,
      linkedReceipts: 0,
      linkedRevenue: 0,
      visitRows: [{ id: "private" }]
    }
  });
  const data = await loadOperation("hall", input);
  assert.equal(data.rows[0].values.noShowRate, 25);
  assert.equal(data.rows[0].values.linkedRevenue, null);
  assert.doesNotMatch(JSON.stringify(data), /private/);
});

test("Return rates use mature guests and distinguish missing data from zero", async () => {
  const { loadOperation } = setup({
    guests: {
      summary: { returningGuests: 3, activeGuests: 5 },
      rates: [
        { days: 7, eligible: 8, returned: 0 },
        { days: 30, eligible: 0, returned: 0 }
      ],
      discounts: {},
      risk: {}
    }
  });
  const { values } = (await loadOperation("guests", input)).rows[0];
  assert.equal(values.returningShare, 60);
  assert.equal(values.retention7, 0);
  assert.equal(values.retention30, null);
});

test("Unpriced write-offs do not understate losses or invalidate known shortages", async () => {
  const { loadOperation } = setup({
    losses: {
      financial: { totals: { discountKnown: 0, discounts: 0 } },
      stock: [
        { kind: "write_off", value: 75 },
        { kind: "write_off", value: null },
        { kind: "correction", value: 20 }
      ],
      absent: { guests: 0 },
      pauses: []
    }
  });
  const { values } = (await loadOperation("losses", input)).rows[0];
  assert.equal(values.writeOffs, null);
  assert.equal(values.shortages, 20);
  assert.equal(values.discounts, null);
});
