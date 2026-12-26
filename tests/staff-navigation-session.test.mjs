import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { canCreatePosOrder, canAccessKitchen } = loadTypeScript("src/lib/order-flow/permissions.ts");

function authentication(role, sessionOverrides = {}, request = {}) {
  const calls = [];
  const session = { subject_type: "staff", subject_id: "fixture-staff", revoked_at: null,
    expires_at: new Date(Date.now() + 60_000).toISOString(), ...sessionOverrides };
  const auth = loadTypeScript("src/lib/admin-auth.ts", {
    "server-only": {},
    "node:crypto": crypto,
    "next/headers": {
      headers: async () => new Headers({ host: request.host ?? "localhost" }),
      cookies: async () => ({
        get: key => key === "acore_demo_role" ? request.cookie : { value: "fixture-token" },
        set: (key, value, options) => { request.cookie = { key, value, options }; }
      })
    },
    "@/lib/phone": { normalizeRussianPhone: (value) => value },
    "@/lib/password-auth": {},
    "@/lib/totp": {},
    "@/lib/database/server": { createDatabaseServerClient: () => ({ from(table) {
      const filters = [];
      const builder = {
        select() { return builder; },
        eq(key, value) { filters.push([key, "eq", value]); return builder; },
        in(key, value) { filters.push([key, "in", value]); return builder; },
        is(key, value) { filters.push([key, "is", value]); return builder; },
        gt(key, value) { filters.push([key, "gt", value]); return builder; },
        async maybeSingle() {
          calls.push({ table, filters });
          if (table === "app_sessions") {
            const valid = session.revoked_at === null && new Date(session.expires_at) > new Date();
            return { data: valid ? session : null, error: null };
          }
          return { data: { id: "fixture-staff", name: "Fixture", phone: "+70000000000", role, is_active: true }, error: null };
        }
      };
      return builder;
    } }) }
  });
  return { auth, calls };
}

test("only an authenticated local demo owner may switch roles and return from a restricted workspace", async () => {
  const previous = process.env;
  process.env = {
    ...previous, SESSION_SECRET: "staff-navigation-fixture", ACORE_DEMO: "1", STAGING_UI_MODE: "false",
    APP_ORIGIN: "http://localhost", DATABASE_URL: "postgresql://127.0.0.1/acore_demo",
    PAYMENTS_ENABLED: "false", ORDER_STATUS_NOTIFICATIONS_ENABLED: "false",
    ADMIN_PHONE: "+70000000000", ADMIN_PASSWORD_HASH: "$2b$fixture"
  };
  try {
    const request = {};
    const { auth } = authentication("owner", {}, request);
    assert.equal((await auth.getCurrentStaff()).demoRole, "owner");
    await auth.setDemoRole("waiter", "north");
    assert.equal(request.cookie.options.httpOnly, true);
    const waiter = await auth.getCurrentStaff();
    assert.equal(waiter.role, "cashier");
    assert.equal(waiter.demoRole, "waiter");
    assert.equal(waiter.demoLocationId, "north");
    assert.equal(await auth.isAdminAuthenticated(), false);
    request.cookie.value = request.cookie.value.replace("north", "south");
    assert.equal((await auth.getCurrentStaff()).demoLocationId, undefined);
    await auth.setDemoRole("kitchen_worker", "south");
    assert.equal((await auth.getCurrentStaff()).role, "cook");
    await auth.setDemoRole("owner", "south");
    assert.equal((await auth.getCurrentStaff()).role, "owner");

    const legacy = authentication("admin", { subject_type: "admin", subject_ref_hash: auth.getAdminActorHash() }, {});
    await legacy.auth.setDemoRole("manager", "north");
    const manager = await legacy.auth.getCurrentStaff();
    assert.equal(manager.role, "manager");
    assert.equal(manager.legacy, false);
    await legacy.auth.setDemoRole("owner", "north");
    assert.equal((await legacy.auth.getCurrentStaff()).legacy, true);

    for (const role of ["admin", "manager", "cashier", "cook"]) {
      const employee = authentication(role, {}, request);
      assert.equal((await employee.auth.getCurrentStaff()).demoRole, undefined);
      await assert.rejects(employee.auth.setDemoRole("owner", "north"));
    }
    request.host = "example.org";
    assert.equal((await auth.getCurrentStaff()).demoRole, undefined);
    await assert.rejects(auth.setDemoRole("owner", "north"));
    request.host = "localhost";
    process.env.ACORE_DEMO = "0";
    assert.equal((await auth.getCurrentStaff()).demoRole, undefined);
  } finally {
    process.env = previous;
  }
});

for (const role of ["owner", "admin"]) {
  test(`${role} keeps the same authenticated identity across ERP, POS, and kitchen reads`, async () => {
    const previous = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "staff-navigation-local-fixture-secret";
    try {
      const { auth, calls } = authentication(role);
      for (let index = 0; index < 3; index++) {
        const staff = await auth.getCurrentStaff();
        assert.equal(staff.role, role);
        assert.equal(staff.id, "fixture-staff");
        assert.equal(canCreatePosOrder(staff.role), true);
        assert.equal(canAccessKitchen(staff.role), true);
      }
      assert.equal(calls.filter((call) => call.table === "app_sessions").length, 3);
      for (const call of calls.filter((call) => call.table === "app_sessions")) {
        assert.ok(call.filters.some(([key, operator, value]) => key === "revoked_at" && operator === "is" && value === null));
        assert.ok(call.filters.some(([key, operator]) => key === "expires_at" && operator === "gt"));
        assert.ok(call.filters.some(([key, operator, values]) => key === "subject_type" && operator === "in" && values.join() === "admin,staff"));
      }
    } finally {
      if (previous === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = previous;
    }
  });
}

test("expired and revoked staff sessions remain unauthenticated during navigation", async () => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "staff-navigation-local-fixture-secret";
  try {
    for (const overrides of [{ revoked_at: new Date().toISOString() }, { expires_at: "2020-01-01T00:00:00Z" }]) {
      const { auth } = authentication("owner", overrides);
      assert.equal(await auth.getCurrentStaff(), null);
    }
  } finally {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  }
});
