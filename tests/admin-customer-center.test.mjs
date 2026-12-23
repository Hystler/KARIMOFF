import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { readCustomerQuery, filterCustomerPage, customerCenterHref } = loadTypeScript("src/lib/admin-customer-filters.ts");
const { loyaltyTransactionLabels, loyaltyTransactionReason } = loadTypeScript("src/lib/loyalty-labels.ts");

const fixture = Array.from({ length: 31 }, (_, i) => ({
  id: `u${i}`,
  name: i === 27 ? "Алёна Иванова" : `Гость ${i}`,
  phone: i === 27 ? "+70000001122" : "+70000001111",
  created_at: `2026-12-${String(i % 28 + 1).padStart(2, "0")}T00:00:00Z`,
  points_balance: i,
  order_total: 3100 - i * 100,
  order_count: i % 7,
  identities: (i % 3 === 0 ? ["phone", "max"] : i % 3 === 1 ? ["phone"] : ["telegram"]).map((provider) => ({ provider }))
}));

test("filters and sort the full list before slicing a page", () => {
  const query = readCustomerQuery({ channel: "both", sort: "points", page: "2" });
  const result = filterCustomerPage(fixture, query, 5);
  assert.equal(result.total, 11);
  assert.equal(result.pageCount, 3);
  assert.deepEqual(result.customers.map((item) => item.id), ["u15", "u12", "u9", "u6", "u3"]);
  assert.equal(filterCustomerPage(fixture, readCustomerQuery({ q: "алена" })).customers[0].id, "u27");
  assert.equal(filterCustomerPage(fixture, readCustomerQuery({ q: "8 (000) 000-11-22" })).customers[0].id, "u27");
  assert.equal(filterCustomerPage(fixture, readCustomerQuery({ sort: "name" })).customers[0].id, "u27");
  assert.equal(filterCustomerPage(fixture, readCustomerQuery({ sort: "total" })).customers[0].id, "u0");
  assert.equal(filterCustomerPage(fixture, readCustomerQuery({ sort: "frequency" })).customers[0].order_count, 6);
});

test("URL options are validated and retain the chosen filters across pages", () => {
  const query = readCustomerQuery({ q: "Иванов", channel: "both", sort: "points", page: "3" });
  const href = customerCenterHref("/admin/loyalty", query);
  const url = new URL(href, "https://example.test");
  assert.equal(url.pathname, "/admin/loyalty");
  assert.deepEqual(readCustomerQuery(Object.fromEntries(url.searchParams)), query);
  assert.equal(readCustomerQuery({ sort: "invalid", channel: "invalid", page: "Infinity" }, "points").page, 1);
  assert.equal(readCustomerQuery({ sort: "invalid", channel: "invalid" }, "points").sort, "points");
  assert.equal(filterCustomerPage(fixture, readCustomerQuery({ page: "999" })).page, 2);
});

test("loyalty operations render Russian meaning and preserve an explicit detail", () => {
  assert.equal(loyaltyTransactionLabels.earn, "Начисление баллов");
  assert.equal(loyaltyTransactionLabels.spend, "Списание баллов");
  assert.equal(loyaltyTransactionReason({ type: "adjust", description: "Корректировка бонусов при отмене/возврате заказа abc" }), "Отмена или возврат заказа");
  assert.equal(loyaltyTransactionReason({ type: "spend", description: "Подарок гостю" }), "Подарок гостю");
});
