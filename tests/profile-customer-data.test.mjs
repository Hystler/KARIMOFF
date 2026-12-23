import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

function profileDataHarness({ ordersError = null, historyFailure = false } = {}) {
  const customer = { id: "customer-1", name: "Гость", phone: "+70000000000", birthday: null };
  const row = { id: "transaction-1", customer_id: customer.id, created_at: new Date("2026-12-16T12:00:00Z"), type: "earn", points: "12" };
  const countQuery = {
    select: (columns, options) => {
      assert.deepEqual([columns, options], ["id", { count: "exact", head: true }]);
      return countQuery;
    },
    eq: (column, value) => {
      assert.deepEqual([column, value], ["customer_id", customer.id]);
      return countQuery;
    },
    in: (column, values) => {
      assert.deepEqual([column, values], ["payment_status", ["paid", "partially_refunded", "refunded"]]);
      return { count: 137, error: null };
    }
  };
  return loadTypeScript("src/lib/customer-data.ts", {
    "server-only": {},
    "@/lib/customer-auth": { getCurrentCustomer: async () => customer },
    "@/lib/legal-consents": { getCurrentConsentState: async () => ({ granted: true, document_version: "v1" }) },
    "@/lib/avatar": { getCustomerAvatar: async () => ({ avatar: {} }) },
    "@/lib/avatar-schema": { defaultAvatar: {} },
    "@/lib/loyalty": { getLoyaltyAccount: async () => ({ points_balance: 16, total_earned: 130 }) },
    "@/lib/database/errors": { formatMissingTableError: message => message },
    "@/lib/database/server": { createDatabaseServerClient: () => ({ from: () => countQuery }) },
    "@/lib/postgres/server": { getPostgresSql: () => async (_strings, customerId, limit, offset) => {
      assert.equal(customerId, customer.id);
      assert.equal(limit, 3);
      assert.equal(offset, 0);
      if (historyFailure) throw new Error("history unavailable");
      return [row];
    } },
    "@/lib/customer-orders": { getCustomerOrdersForCustomer: async () => ({ orders: ordersError ? [] : [{ id: "order-1" }], error: ordersError }) },
    "@/lib/legal": { LEGAL_VERSION: "v1" }
  });
}

test("profile metric covers the entire paid history, not the order preview", async () => {
  const data = await profileDataHarness().getCustomerProfileData();
  assert.equal(data.orders.length, 1);
  assert.equal(data.paidOrderCount, 137);
});

test("orders and loyalty history fail independently on the profile", async () => {
  const withoutOrders = await profileDataHarness({ ordersError: "orders unavailable" }).getCustomerProfileData();
  assert.equal(withoutOrders.transactions.length, 1);
  assert.equal(withoutOrders.ordersError, "orders unavailable");
  assert.equal(withoutOrders.transactionsError, null);

  const withoutHistory = await profileDataHarness({ historyFailure: true }).getCustomerProfileData();
  assert.equal(withoutHistory.orders.length, 1);
  assert.equal(withoutHistory.ordersError, null);
  assert.equal(withoutHistory.transactionsError, "history unavailable");
});

test("a dashboard keeps the latest and still active orders, while history has every order", async () => {
  const base = { created_at: new Date(), payment_status: "paid" };
  const pastOrders = [
    { ...base, id: "latest", status: "completed" },
    { ...base, id: "cancelled", status: "cancelled" },
    { ...base, id: "in-kitchen", kitchen_status: "cooking" },
    { ...base, id: "old", kitchen_status: "cooking", created_at: new Date(0) },
    { ...base, id: "collected", kitchen_status: "handed_out" }
  ];
  const itemRequests = [];
  const { getCustomerOrdersForCustomer } = loadTypeScript("src/lib/customer-orders.ts", {
    "server-only": {},
    "@/lib/database/server": { createDatabaseServerClient: () => ({
      from: () => ({ select: () => ({ in: (_column, ids) => {
        itemRequests.push(ids);
        return { data: [], error: null };
      } }) })
    }) },
    "@/lib/database/errors": {},
    "@/lib/postgres/server": { getPostgresSql: () => async () => pastOrders }
  });
  const preview = await getCustomerOrdersForCustomer("customer-1", 50, 0, "preview");
  const history = await getCustomerOrdersForCustomer("customer-1");
  assert.deepEqual(preview.orders.map(order => order.id), ["latest", "in-kitchen"]);
  assert.deepEqual(itemRequests[0], ["latest", "in-kitchen"]);
  assert.equal(history.orders.length, pastOrders.length);
});
