import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { localDemoOrigin, isLocalDemoRequest, demoGuestDestination } = loadTypeScript("src/lib/demo-guest.ts");
const { customerBirthday } = loadTypeScript("src/lib/customer-birthday.ts");

test("the guest shortcut only accepts the isolated local demo with payments and delivery notifications off", () => {
  const env = {
    ACORE_DEMO: "1", DATABASE_URL: "postgres://127.0.0.1/acore_demo", APP_ORIGIN: "http://localhost:3001",
    PAYMENTS_ENABLED: "false", ORDER_STATUS_NOTIFICATIONS_ENABLED: "false"
  };
  assert.equal(localDemoOrigin(env), env.APP_ORIGIN);
  assert.equal(isLocalDemoRequest(env, "localhost:3001"), true);
  assert.equal(isLocalDemoRequest(env, "127.0.0.1:3001"), true);
  for (const host of ["localhost:3000", "localhost.example.org:3001", "example.org", null]) {
    assert.equal(isLocalDemoRequest(env, host), false);
  }
  assert.equal(isLocalDemoRequest({ ...env, PAYMENTS_ENABLED: "true" }, "localhost:3001"), false);
  for (const changes of [
    { ACORE_DEMO: undefined }, { STAGING_UI_MODE: "true" }, { PAYMENTS_ENABLED: "true" },
    { ORDER_STATUS_NOTIFICATIONS_ENABLED: undefined }, { APP_ORIGIN: "https://example.org" },
    { DATABASE_URL: "postgres://127.0.0.1/ordinary" }, { DATABASE_URL: "postgres://db.example.org/acore_demo" },
    { DATABASE_URL: "postgres://127.0.0.1/acore_demo?host=example.org" }, { DATABASE_URL: undefined }
  ]) assert.equal(localDemoOrigin({ ...env, ...changes }), null);

  assert.equal(demoGuestDestination("/checkout"), "/checkout");
  for (const page of ["//other.example", "/admin", "/\\other.example", ["/checkout"], undefined]) {
    assert.equal(demoGuestDestination(page), "/profile");
  }
});

test("date-only birthdays survive PostgreSQL Date values and reject impossible days", () => {
  assert.equal(customerBirthday(new Date("2000-02-29T00:00:00Z")), "2000-02-29");
  assert.equal(customerBirthday("2000-02-29"), "2000-02-29");
  for (const value of [null, "2025-02-29", "2000-13-01", "2000-1-1", new Date(NaN)]) {
    assert.equal(customerBirthday(value), null);
  }
});

test("add and remove favourites for the session owner only, reject unavailable products", async () => {
  const guestId = randomUUID();
  // Imported product keys may be PostgreSQL UUIDs without an RFC version nibble.
  const productId = "00000000-0000-0000-0000-000000000007";
  const writes = [];
  let signedIn = false;
  let available = true;
  let refreshes = 0;
  const { setFavouriteAction } = loadTypeScript("src/app/actions/favourites.ts", {
    "next/cache": { refresh: () => refreshes++ },
    zod: { z },
    "@/lib/security/csrf": { assertTrustedRequestOrigin() {} },
    "@/lib/customer-auth": { getCurrentCustomer: () => signedIn ? { id: guestId } : null },
    "@/lib/products": { isPublicMenuProduct: () => available },
    "@/lib/postgres/server": { getPostgresSql: () => async (query, ...params) => {
      if (query[0].includes("select category")) return [{ category: "Паста" }];
      writes.push(params);
    } }
  });
  assert.ok(await setFavouriteAction(productId, true));
  signedIn = true;
  assert.ok(await setFavouriteAction("bad", true));
  available = false;
  assert.ok(await setFavouriteAction(productId, true));
  assert.equal(writes.length, 0);
  available = true;
  assert.equal(await setFavouriteAction(productId, true), null);
  assert.equal(await setFavouriteAction(productId, false), null);
  assert.deepEqual(writes, [[guestId, productId], [guestId, productId]]);
  assert.equal(refreshes, 2);
});

test("read-only demo checkout reprices extras and quantities and rejects unavailable items", async () => {
  const product = {
    id: randomUUID(), price: 320, is_active: true,
    modifier_options: [{ ingredient_id: randomUUID(), is_extra_available: true, max_extra_quantity: 2, extra_price: 25 }]
  };
  const { previewGuestCheckout } = loadTypeScript("src/lib/guest-checkout.ts", {
    "server-only": {},
    "@/lib/cart-pricing": loadTypeScript("src/lib/cart-pricing.ts"),
    "@/lib/format": loadTypeScript("src/lib/format.ts"),
    "@/lib/demo-guest": { localDemoOrigin: () => "http://localhost" },
    "@/lib/order-schema": loadTypeScript("src/lib/order-schema.ts", { zod: { z } }),
    "@/lib/order-time": { validateSameDayMoscowRequestedAt: () => ({ ok: false, message: "Слот прошёл" }) },
    "@/lib/products": { getActiveProductsByIds: () => [product] },
    "@/lib/repeat-order": loadTypeScript("src/lib/repeat-order.ts"),
    "@/lib/settings": { getSiteSettings: () => ({ pickup_enabled: true }) }
  });

  const form = new FormData();
  form.set("delivery_type", "pickup");
  form.set("fulfillment_mode", "asap");
  const offer = { ingredient_id: product.modifier_options[0].ingredient_id, quantity: 2, unit_price: 0 };
  const line = { product_id: product.id, quantity: 2, price: 1, extras: [offer] };
  form.set("cart", JSON.stringify([line]));
  const success = await previewGuestCheckout(form);
  assert.equal(success.stagingPreview, true);
  assert.equal(success.status, "success");
  assert.match(success.message, /740/);
  assert.equal(success.orderId, undefined);
  assert.equal(success.paymentId, undefined);
  for (const data of [[], [{...line, product_id: randomUUID()}], [{...line, extras: [{ ...offer, quantity: 3 }]}]]) {
    form.set("cart", JSON.stringify(data));
    assert.equal((await previewGuestCheckout(form)).status, "error");
  }
});
