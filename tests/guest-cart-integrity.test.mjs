import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import * as zod from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { addCartLine, changeCartLineCustomization, makeCartLineId } = loadTypeScript("src/lib/cart-line-key.ts");
const { resolveCartQuote } = loadTypeScript("src/lib/cart-quote.ts");
const { createOrderSchema } = loadTypeScript("src/lib/order-schema.ts", { zod });
const product = { id: randomUUID(), name: "Ролл", slug: "roll", price: 799, is_active: true };
const plain = { removed: [], extras: [], modifierOptionIds: [], note: "" };

const cartLine = (quantity, customization) => ({
  lineId: makeCartLineId(product.id, customization), product, quantity, customization
});

test("cart edit rejects an overflowing merge and retains both original lines", () => {
  const plainLine = cartLine(11, plain);
  const annotated = cartLine(20, { ...plain, note: "С соусом отдельно" });
  const stored = [plainLine, annotated];
  assert.throws(() => changeCartLineCustomization(stored, annotated.lineId, plain), /20 порций/);
  assert.deepEqual(stored.map(line => line.quantity), [11, 20]);
  assert.equal(stored[1].customization.note, "С соусом отдельно");
  assert.throws(() => addCartLine(stored, cartLine(10, plain)), /20 порций/);

  const smaller = { ...annotated, quantity: 9 };
  assert.deepEqual(changeCartLineCustomization([plainLine, smaller], annotated.lineId, plain), [cartLine(20, plain)]);
});

test("live quote uses catalog base, option and extra prices and keeps unavailable selections explicit", () => {
  const ingredient_id = randomUUID();
  const optionId = randomUUID();
  const current = { ...product,
    modifier_options: [{ ingredient_id, name: "Сыр", is_extra_available: true, extra_price: 25.5, max_extra_quantity: 2 }],
    modifier_groups: [{ id: "size", min_selections: 1, max_selections: 1, options: [{ id: optionId, price_delta: 100 }] }]
  };
  const line = { product_id: product.id, quantity: 2, removed_ingredient_ids: [], note: "Пожалуйста",
    extras: [{ ingredient_id, quantity: 2, unit_price: 10 }], modifier_option_ids: [optionId]
  };
  const quote = resolveCartQuote([line], [current]);
  assert.deepEqual(quote.prices, [95_000]);
  assert.equal(quote.subtotal, 190_000);
  assert.equal(quote.entries[0].customization.extras[0].unit_price, 25.5);
  assert.equal(quote.entries[0].customization.note, "Пожалуйста");
  assert.match(resolveCartQuote([line], []).entries[0].issue, /недоступно/);
  const changed = resolveCartQuote([line], [{ ...current, modifier_options: [] }]);
  assert.deepEqual(changed.prices, [null]);
  assert.match(changed.entries[0].issue, /Состав блюда изменился/);
});

test("checkout accepts 800 characters and returns a Russian field error at 801", () => {
  const base = { delivery_type: "pickup", fulfillment_mode: "asap", receipt_email: "test@example.invalid",
    cart: [{ product_id: product.id, quantity: 1 }] };
  assert.equal(createOrderSchema.safeParse({ ...base, comment: "я".repeat(800) }).success, true);
  const result = createOrderSchema.safeParse({ ...base, comment: "я".repeat(801) });
  assert.equal(result.success, false);
  assert.deepEqual(result.error.issues[0].path, ["comment"]);
  assert.match(result.error.issues[0].message, /Комментарий к заказу.*800 символов/);
});

test("web RPC uses the checked transaction, rolls back a late price change and retains the idempotency key", async () => {
  const calls = [];
  const transaction = {};
  const idempotencyKey = randomUUID();
  const store = new Map();
  let staged;
  const { createOrder } = loadTypeScript("src/lib/order-flow/service.ts", {
    "server-only": {},
    "@/lib/database/server": { createDatabaseServerClient: () => ({
      async rpc(name, args, executor) {
        assert.equal(name, "create_site_order_with_payment_from_whitelist");
        assert.equal(executor, transaction);
        assert.equal(args.p_idempotency_key, idempotencyKey);
        assert.equal(args.p_payment_idempotency_key, idempotencyKey);
        staged = store.get(idempotencyKey) ?? { order_id: randomUUID(), payment_id: randomUUID(), total: "799.00" };
        return { data: [staged], error: null };
      }
    }) },
    "@/lib/postgres/server": { getPostgresSql: () => ({
      async begin(work) {
        try {
          const result = await work(transaction);
          store.set(idempotencyKey, staged);
          calls.push("commit");
          return result;
        } catch (error) {
          calls.push("rollback");
          throw error;
        }
      }
    }) },
    "@/lib/observability": { logOperationalEvent: () => calls.push("logged") }
  });
  const input = { source: "web", requiresPayment: true, deliveryType: "pickup", idempotencyKey, items: [] };
  await assert.rejects(createOrder({ ...input, expectedTotalKopecks: 64_900 }), /CHECKOUT_TOTAL_CHANGED/);
  assert.deepEqual(calls, ["rollback"]);
  assert.equal(store.size, 0);
  const first = await createOrder({ ...input, expectedTotalKopecks: 79_900 });
  const retry = await createOrder({ ...input, expectedTotalKopecks: 79_900 });
  assert.deepEqual(first, retry);
  assert.equal(store.size, 1);
  assert.deepEqual(calls, ["rollback", "commit", "logged", "commit", "logged"]);
});
