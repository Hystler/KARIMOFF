import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { parseAnalyticsFilters } = loadTypeScript("src/lib/analytics/filters.ts");
const { getAnalyticsRange } = loadTypeScript("src/lib/analytics/periods.ts");
const require = createRequire(import.meta.url);
const modules = new Map();

function renderModule(file) {
  const path = resolve(file);
  if (modules.has(path)) return modules.get(path).exports;
  const loadedModule = { exports: {} };
  modules.set(path, loadedModule);
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText;
  new Function("require", "exports", "module", code)((name) => {
    if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
    if (name === "next/link") return { __esModule: true, default: (input) => {
      const props = {...input}; delete props.prefetch; delete props.scroll;
      return createElement("a", props);
    }};
    if (name === "next/navigation") return { useSearchParams: () => new URLSearchParams() };
    if (name.startsWith("@/") || name.startsWith(".")) {
      const base = name.startsWith("@/") ? resolve("src", name.slice(2)) : resolve(dirname(path), name);
      const target = [base + ".ts", base + ".tsx"].find(existsSync);
      if (!target) throw Error(`Missing test import ${name}`);
      return renderModule(target);
    }
    return require(name);
  }, loadedModule.exports, loadedModule);
  return loadedModule.exports;
}

test("overview places time, fulfillment and payments first, preserves assortment and keeps compact baskets after delivery", () => {
  const { AnalyticsOverview } = renderModule("src/components/admin/analytics/AnalyticsOverview.tsx");
  const kpi = { current: 1, previous: 0, delta: { absolute: 1, direction: "new", percent: null }, sparkline: [] };
  const range = getAnalyticsRange({ period: "today", now: new Date("2026-12-23T13:00:00Z") });
  const breakdown = { id: "one", name: "Центральная", revenue: 100, sales: 1, averageCheck: 100, refunds: 0, itemsPerCheck: 2, share: 100, delta: kpi.delta };
  const dashboard = {
    operatingHours: [9, 10, 11, 12, 13], hasOutsideSales: true,
    filters: parseAnalyticsFilters({ period: "today" }), range, comparisonRange: range,
    kpis: { revenue: kpi, grossProfit: kpi, sales: kpi, averageCheck: kpi, grossProfitAvailable: true, foodCost: kpi, grossMarginPercent: 20, foodCostCoveragePercent: 100,
      averageOrdersPerDay: kpi, averageReceiptsPerDay: kpi, items: kpi, refunds: kpi },
    revenueMix: [{channel: "web", revenue: 100, sales: 1, share: 100}], timeline: [], heatmap: [], weekdays: [{ weekday: 1, revenue: 100, sales: 1, averageCheck: 100 }],
    products: [{ key: "dish", name: "Чай", category: "Напитки для проверки фильтра", quantity: 1, revenue: 100, foodCost: 20, grossProfit: 80, grossMarginPercent: 80, averagePrice: 100, share: 100, previousRevenue: 0, delta: kpi.delta, channel: "web", mappingStatus: "mapped" }],
    locations: [breakdown], terminals: [breakdown], employees: [breakdown], categories: [breakdown], payments: [{...breakdown, method: "cash"}],
    paymentOperations: { attempts: 1, succeeded: 1, pending: 0, canceled: 0, successRate: 100, refunds: 0, refundAmount: 0, partialRefunds: 0, averagePendingToPaidSeconds: null, averagePaidToHandedOutSeconds: null },
    fiscalOperations: { prepaymentRegistered: 1, closingRegistered: 1, pending: 0, errors: 0, averageRegistrationSeconds: null },
    intelligence: { insights: [], categoryCards: [], hourlyDemand: [], calendar: [], dayparts: [], treemap: [], averageTicketFactors: { itemsPerReceipt: kpi, averageItemValue: kpi },
      revenueBridge: { previous: 0, current: 1, receiptEffect: 1, ticketEffect: 0, refundChange: 0 }, basketSizes: [{ bucket: "1", receipts: 1, averageRevenue: 100 }],
      basketPairs: [{ leftKey: "one", rightKey: "two", leftName: "Чай", rightName: "Пирог", baskets: 2, support: 50, confidence: 100 }] }
  };
  const html = renderToStaticMarkup(createElement(AnalyticsOverview, { dashboard, fulfillment: [{method: "pickup", sales: 1}], delivery: createElement("section", {id: "delivery-result"}, "Доставка") }));
  assert.match(html, /09:00–14:00/);
  assert.equal((html.match(/role="gridcell"/g) ?? []).length, 35);
  assert.match(html, /Чеки вне графика учтены/);
  const ids = ["main-analytics-chart", "heatmap", "weekday-sales", "fulfillment", "channels", "payments", "payment-operations", "category-intelligence", "hourly-demand", "calendar-demand", "sales-treemap", "products", "locations", "employees", "fiscal-receipts", "delivery-result", "basket-sizes", "basket-intelligence"];
  const positions = ids.map((id) => html.indexOf(`id="${id}"`));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.doesNotMatch(html, /Концентрация выручки|id="pareto"/);
  assert.match(html, /Самовывоз/);
  assert.match(html, /aria-label="Поиск в рейтинге товаров"/);
  assert.match(html, /aria-label="Найти пару товаров"/);
  assert.match(html, /class="productDelta"/);
  assert.match(html, /Себестоимость/);
});

test("fulfillment query counts completed canonical sales once with both item filters and assigned locations", async () => {
  let statement, values;
  const { getFulfillmentOverview } = loadTypeScript("src/lib/analytics/fulfillment-overview.ts", {
    "server-only": {}, "@/lib/postgres/server": { getPostgresSql: () => ({ unsafe: async (sql, params) => {
      statement = sql; values = params; return [{ method: "pickup", sales: 4 }];
    }}) }
  });
  const filters = parseAnalyticsFilters({ period: "today", category: "Напитки для проверки фильтра", product: "p-1", fulfillment: "pickup", hourFrom: "11", hourTo: "12" });
  const result = await getFulfillmentOverview({ filters, range: getAnalyticsRange({ period: "today" }), scope: { role: "manager", locationIds: ["order:location:one"], cacheKey: "scope" } });
  assert.deepEqual(result, [{method: "pickup", sales: 4}]);
  assert.match(statement, /from public\.canonical_analytics_sales s/);
  assert.match(statement, /s\.analytics_included = true/);
  assert.match(statement, /and s\.sale_count_eligible/);
  assert.match(statement, /o\.delivery_type in \('pickup', 'delivery'\).*unknown/);
  assert.match(statement, /exists \(\s*select 1 from public\.analytics_sale_items i where i\.sale_id = s\.sale_id and /);
  assert.match(statement, /fulfillment_order\.delivery_type = 'pickup'/);
  assert.ok(values.some((v) => Array.isArray(v) && v.includes("order:location:one")));
  assert.ok(values.some((v) => Array.isArray(v) && v.includes("Напитки для проверки фильтра")));
  assert.ok(values.includes("p-1"));
  assert.doesNotMatch(statement, /Напитки для проверки фильтра|p-1|order:location:one/);
});
