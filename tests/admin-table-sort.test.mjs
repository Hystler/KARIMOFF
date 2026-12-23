import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { sortTableRows, nextTableSort } = loadTypeScript("src/lib/table-sort.ts");
const { parseAnalyticsFilters, analyticsFiltersToParams } = loadTypeScript("src/lib/analytics/filters.ts");

const rows = [
  { id: "ten", values: { money: 10, name: "Стол 10" }, searchText: "Стол 10 · Летний зал" },
  { id: "unknown", values: { money: null, name: "" } },
  { id: "twenty", values: { money: 20, name: "Стол 2" }, searchText: "Стол 2 · Тёмный зал" },
  { id: "tie", values: { money: 20, name: "Стол 3" }, searchText: "Стол 3 · Тёмный зал" },
  { id: "negative", values: { money: -5, name: "Абрикос" } },
  { id: "bad", values: { money: NaN, name: null } },
  { id: "zero", values: { money: 0, name: "Яблоко" } }
];
const ids = (rows) => rows.map((row) => row.id);

test("table sorting compares raw numbers, retains ties, and leaves unavailable values last in either direction", () => {
  assert.deepEqual(ids(sortTableRows(rows, { column: "money", direction: "desc" })), ["twenty", "tie", "ten", "zero", "negative", "unknown", "bad"]);
  assert.deepEqual(ids(sortTableRows(rows, { column: "money", direction: "asc" })), ["negative", "zero", "ten", "twenty", "tie", "unknown", "bad"]);
  assert.deepEqual(ids(sortTableRows(rows, null)), ids(rows));
});

test("table sorting supports Russian names with numeric labels and multi-term search", () => {
  assert.deepEqual(ids(sortTableRows(rows, { column: "name", direction: "asc" })), ["negative", "twenty", "tie", "ten", "zero", "unknown", "bad"]);
  assert.deepEqual(ids(sortTableRows(rows, { column: "money", direction: "desc" }, "ТЕМНЫЙ  стол")), ["twenty", "tie"]);
  assert.deepEqual(ids(sortTableRows(rows, null, "неизвестный запрос")), []);
});

test("changing a sortable header starts from its selected default and switches direction on subsequent clicks", () => {
  const first = nextTableSort(null, "money", "desc");
  assert.deepEqual(first, { column: "money", direction: "desc" });
  assert.deepEqual(nextTableSort(first, "money", "desc"), { column: "money", direction: "asc" });
  assert.deepEqual(nextTableSort(first, "name", "asc"), { column: "name", direction: "asc" });
});

test("sales sort options round-trip through report filters", () => {
  for (const field of ["fulfillment", "person", "items", "refund", "payment"]) {
    const filters = parseAnalyticsFilters({ sort: field, direction: "asc", page: "8" });
    assert.equal(filters.sort, field);
    assert.equal(filters.direction, "asc");
    assert.equal(analyticsFiltersToParams(filters).get("sort"), field);
    assert.equal(parseAnalyticsFilters(analyticsFiltersToParams(filters)).sort, field);
  }
  assert.equal(parseAnalyticsFilters({ sort: "random" }).sort, "date");
});

// Test the React row contract without a browser or live admin data. Hooks are
// supplied by a table controller so the actual header and row output can be inspected.
function testTableComponents(controller) {
  const source = readFileSync("src/components/admin/TableSort.tsx", "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true
  } }).outputText;
  const require = createRequire(import.meta.url);
  const exports = {};
  new Function("require", "exports", compiled)((id) => {
    if (id === "react") return { ...React, useContext: () => controller, useMemo: (fn) => fn() };
    if (id === "@/lib/table-sort") return loadTypeScript("src/lib/table-sort.ts");
    if (id.endsWith(".css")) return {};
    return require(id);
  }, exports);
  return exports;
}

test("sortable rows preserve their React key, form identity, hidden ID and selection action after reordering", () => {
  const controller = { sort: null, query: "", setSort(update) { this.sort = typeof update === "function" ? update(this.sort) : update; } };
  // React event handlers receive a setter function independent of its object.
  controller.setSort = controller.setSort.bind(controller);
  const { SortButton, SortHeader, SortBody } = testTableComponents(controller);
  let selected = null;
  let deleted = null;
  const records = ["row-a", "row-b"].map((id, index) => {
    const form = React.createElement("form", { action: () => { deleted = id; } },
      React.createElement("input", { type: "hidden", name: "id", value: id }),
      React.createElement("input", { name: "price", defaultValue: index + 1 }),
      React.createElement("button", { type: "button", onClick: () => { selected = id; } }, "Выбрать"));
    return { key: id, values: { price: index + 1 },
      content: React.createElement("tr", null, React.createElement("td", null, form)) };
  });
  const before = SortBody({ rows: records }).props.children;
  const button = SortButton({ column: "price", defaultDirection: "desc", children: "Цена" });
  assert.equal(button.props.type, "button");
  button.props.onClick();
  assert.equal(SortHeader({ column: "price", children: "Цена" }).props["aria-sort"], "descending");
  const after = SortBody({ rows: records }).props.children;
  assert.deepEqual(after.map(element => element.key), ["row-b", "row-a"]);
  assert.equal(after[0].props.children, before[1].props.children);
  assert.equal(after[1].props.children, before[0].props.children);
  const form = after[0].props.children.props.children.props.children;
  assert.equal(form.props.children[0].props.value, "row-b");
  assert.equal(form.props.children[1].props.defaultValue, 2);
  form.props.children[2].props.onClick();
  form.props.action();
  assert.equal(selected, "row-b");
  assert.equal(deleted, "row-b");
  button.props.onClick();
  assert.equal(SortHeader({ column: "price", children: "Цена" }).props["aria-sort"], "ascending");
});
