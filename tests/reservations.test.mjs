import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { MINUTE, addTable, assignedSeats, at, availableAt, calendarDays, dayBounds, dayKey, fit,
  newRoom, occupiedTables, phoneNumber, validDate } = loadTypeScript("src/lib/reservations/model.ts");
const { bookingSchema, layoutError } = loadTypeScript("src/lib/reservations/validation.ts", { zod: { z } });
const { dailyPreorders, calculateNeeds } = loadTypeScript("src/lib/reservations/preparation.ts");
const zone = "Europe/Moscow";
const start = at("2026-12-31", "23:30", zone);
const party = {
  id: "r1", tableIds: [1, 2], status: "confirmed", guests: 7, start, end: start + 60 * MINUTE,
  occupiedFrom: start, occupiedUntil: start + 70 * MINUTE
};

test("venue time crosses midnight, year and daylight transitions without assuming a 24 hour calendar day", () => {
  assert.equal(new Date(start).toISOString(), "2026-12-31T20:30:00.000Z");
  assert.equal(dayKey(party.end, zone), "2027-01-01");
  const [from, to] = dayBounds("2026-03-29", "Europe/Berlin");
  assert.equal(to - from, 23 * 60 * MINUTE);
  assert.equal(validDate("2026-02-29"), false);
  assert.equal(validDate("2028-02-29"), true);
  const december = calendarDays("2026-12-29");
  assert.equal(december[0], "2026-11-30");
  assert.ok(december.includes("2027-01-01"));
});

test("occupied table intervals include cleanup and exclude both touching boundaries", () => {
  const rows = [party, { ...party, id: "cancelled", tableIds: [3], occupiedFrom: null, occupiedUntil: null }];
  const occupied = (a, b, except) => [...occupiedTables(rows, start + a * MINUTE, start + b * MINUTE, start, except).keys()];
  assert.deepEqual(occupied(-90, 0), []);
  assert.deepEqual(occupied(61, 70), [1, 2]);
  assert.deepEqual(occupied(70, 90), []);
  assert.deepEqual(occupied(1, 50, "r1"), []);
  assert.equal(availableAt(rows, [2], start, 95, start)[0], start + 75 * MINUTE);
  const overrun = { ...party, status: "seated" };
  const now = start + 85 * MINUTE;
  assert.equal(occupiedTables([overrun], now, now + 1, now).get(1), overrun);
});

test("linked tables show the actual number seated only once", () => {
  const tables = [{ id: 1, capacity: 4 }, { id: 2, capacity: 4 }];
  assert.deepEqual(tables.map(t => assignedSeats(party, t, tables)), [4, 3]);
  assert.deepEqual(tables.map(t => assignedSeats({ ...party, arrived: 5 }, t, tables)), [4, 1]);
});

test("staff can build a room without overlapping tables and compact the layout without changing IDs", () => {
  const r = newRoom("Зал");
  assert.equal(layoutError(r), null);
  let compacted = false;
  while (r.tables.length < 20) {
    const next = addTable(r.tables);
    assert.ok(next);
    assert.deepEqual(next.tables.slice(0, -1).map(t => t.id), r.tables.map(t => t.id));
    compacted ||= next.compact;
    r.tables = next.tables;
    assert.equal(layoutError(r), null);
  }
  assert.equal(compacted, true);
  assert.match(layoutError({ ...r, tables: r.tables.map(t => ({ ...t, label: "А" })) }), /уже есть/);
  const [first, second] = r.tables;
  assert.match(layoutError({ ...r, tables: [first, { ...second, x: first.x, y: first.y }] }), /Раздвиньте/);
  const outside = { ...first, x: 1200, y: -20, capacity: 24, rotated: true };
  assert.equal(layoutError({ ...r, tables: [fit(outside)] }), null);
});

test("waiting list does not take tables, phone is optional and invalid totals stay invalid", () => {
  const b = { roomId: "00000000-0000-4000-8000-000000000001", status: "waiting", source: "visit", guestName: "Гость",
    phone: "", guests: 3, children: 1, note: "", day: "2026-12-25", time: "18:10", duration: 100, tableIds: [], arrived: null, preorder: [] };
  const ok = changes => bookingSchema.safeParse({ ...b, ...changes }).success;
  assert.ok(ok({}));
  assert.ok(!ok({ tableIds: [3] }));
  assert.ok(!ok({ status: "confirmed" }));
  assert.ok(!ok({ status: "confirmed", tableIds: [1, 1] }));
  assert.ok(!ok({ children: 4 }));
  assert.ok(!ok({ time: "24:01" }));
  assert.ok(!ok({ phone: "позвонить" }));
  assert.equal(phoneNumber("8 (000) 000-00-00"), "+7" + "0".repeat(10));
  assert.equal(phoneNumber(""), "");
});

test("kitchen sheet totals only confirmed and seated dishes in the selected local day", () => {
  const orders = ["waiting", "confirmed", "seated", "pending", "finished", "cancelled", "no_show"].map(status =>
    ({ ...party, status, preorder: [{ id: "b", name: "Бургер", quantity: 2 }] }));
  const prep = dailyPreorders([...orders, { ...orders[1], start: party.end }], "2026-12-31", zone);
  assert.equal(prep.visits.length, 2);
  assert.equal(prep.dishes[0].quantity, 4);
});

test("shared ingredients, gross yield, available stock and batches are counted once", () => {
  const base = { productId: "one", ingredientId: "flour", name: "Мука", amount: 80, recipeUnit: "g",
    unit: "g", waste: 20, available: 50, pack: 200, active: true, batchQuantity: null, batchUnit: null, batchMinutes: null };
  const result = calculateNeeds([{ id: "one", quantity: 2 }, { id: "two", quantity: 1 }, { id: "unknown", name: "Новинка", quantity: 1 }],
    [base, { ...base, productId: "two", amount: .08, recipeUnit: "kg" },
      { ...base, name: "Булочка", ingredientId: "bun", recipeUnit: "pcs", unit: "pcs", amount: 3, waste: 0,
        available: 1, batchQuantity: 4, batchMinutes: 20, batchUnit: "pcs" }]);
  assert.deepEqual(result.missing, ["Новинка"]);
  const flour = result.needs.find(i => i.name === "Мука");
  assert.equal(flour.quantity, 300);
  assert.equal(flour.shortage, 250);
  assert.equal(flour.packs, 2);
  const buns = result.needs.find(i => i.name === "Булочка");
  assert.equal(buns.batches, 2);
  assert.equal(buns.minutes, 40);
  assert.equal(buns.packs, null);
});
