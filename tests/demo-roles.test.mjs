import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const locations = [
  { id: "north", key: "north-key", isDefault: true },
  { id: "south", key: "south-key", isDefault: false }
];

test("role changes preserve the selected active location and reject untrusted requests", async () => {
  const selected = [];
  const headers = new Headers({ origin: "http://localhost", host: "localhost" });
  let staff = { demoRole: "owner" };
  const { switchDemoRole } = loadTypeScript("src/lib/demo-roles-action.ts", {
    "next/headers": { headers: async () => headers },
    "./admin-auth": {
      getCurrentStaff: async () => staff,
      setDemoRole: async (demoRole, demoLocationId) => {
        selected.push(demoRole);
        staff = { demoRole, demoLocationId };
      }
    },
    "./order-flow/queries": { getOrderLocations: async () => locations }
  });
  assert.equal(await switchDemoRole("waiter", "south-key"), "/pos?location=south");
  assert.equal(await switchDemoRole("kitchen_worker"), "/kitchen?location=south");
  assert.equal(await switchDemoRole("manager"), "/admin?location=south");
  assert.equal(await switchDemoRole("cook", "inactive"), "/kitchen?location=north");
  assert.equal(await switchDemoRole("constructor"), null);
  headers.set("origin", "http://example.org");
  assert.equal(await switchDemoRole("owner"), null);
  headers.set("origin", "http://localhost");
  staff = { role: "admin" };
  assert.equal(await switchDemoRole("owner"), null);
  assert.deepEqual(selected, ["waiter", "kitchen_worker", "manager", "cook"]);
});

test("demo staff only see their signed location even if the owner has other assignments", async () => {
  const staff = { role: "manager", demoRole: "manager", demoLocationId: "south", id: "owner" };
  const imports = {
    "server-only": {},
    "@/lib/admin-auth": { getCurrentStaff: async () => staff },
    "./queries": { getOrderLocations: async () => locations },
    "@/lib/postgres/server": { getPostgresSql: () => async () => [{ order_location_id: "north" }] }
  };
  const access = loadTypeScript("src/lib/order-flow/access.ts", imports);
  const analytics = loadTypeScript("src/lib/analytics/permissions.ts", imports);
  assert.deepEqual((await analytics.getAnalyticsScope()).locationIds, ["order:location:south"]);
  for (const [demoRole, role] of [["manager", "manager"], ["waiter", "cashier"], ["kitchen_worker", "cook"]]) {
    Object.assign(staff, { demoRole, role });
    assert.equal(await access.canStaffAccessOrderLocation(staff, "north"), false);
    assert.equal(await access.canStaffAccessOrderLocation(staff, "south"), true);
    if (role !== "manager") await assert.rejects(analytics.getAnalyticsScope(), analytics.AnalyticsAccessError);
  }
  assert.deepEqual(await access.getAccessibleOrderLocations({ ...staff, demoLocationId: undefined }), []);
  const actualEmployee = { id: "employee", role: "manager", legacy: false };
  assert.equal(await access.canStaffAccessOrderLocation(actualEmployee, "south"), false);
  assert.equal(await access.canStaffAccessOrderLocation(actualEmployee, "north"), true);
});

test("restricted demo roles cannot use the ERP order action to bypass the kitchen or POS workspace", async () => {
  let staff;
  const { updateOrderStatusAction } = loadTypeScript("src/app/admin/orders/actions.ts", {
    "next/cache": {},
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "@/lib/admin-auth": { getCurrentStaff: async () => staff },
    "@/lib/audit": {},
    "@/lib/order-flow/access": {},
    "@/lib/order-flow/permissions": {},
    "@/lib/order-flow/service": {},
    "@/lib/order-flow/types": {},
    "@/lib/postgres/server": {},
    "@/lib/payments/yookassa/repository": {},
    "@/lib/payments/yookassa/service": {}
  });
  for (const demoRole of ["cook", "kitchen_worker", "waiter"]) {
    staff = { role: demoRole === "waiter" ? "cashier" : "cook", demoRole };
    const target = staff.role === "cashier" ? "/pos" : "/kitchen";
    await assert.rejects(updateOrderStatusAction(new FormData()), { message: target });
  }
  staff = { role: "cook" };
  await assert.rejects(updateOrderStatusAction(new FormData()), /missing_id/);
});

test("a kitchen worker may start station items but only a cook can mark them ready", async () => {
  const staff = { role: "cook", demoRole: "kitchen_worker" };
  const transitions = [];
  const { transitionKitchenOrderAction } = loadTypeScript("src/app/kitchen/actions.ts", {
    "next/cache": { revalidatePath() {} },
    "@/lib/admin-auth": { getCurrentStaff: async () => staff },
    "@/lib/order-flow/access": { canStaffAccessOrder: async () => true },
    "@/lib/order-flow/kitchen-stations": { kitchenStations: ["main"] },
    "@/lib/order-flow/permissions": loadTypeScript("src/lib/order-flow/permissions.ts"),
    "@/lib/order-flow/service": {
      transitionOrder: async input => { transitions.push(input.status); return {}; }
    },
    "@/lib/order-flow/types": loadTypeScript("src/lib/order-flow/types.ts")
  });
  const data = new Map([
    ["order_id", "11111111-1111-4111-8111-111111111111"], ["from_status", "new"], ["to_status", "cooking"]
  ]);
  const run = async () => (await transitionKitchenOrderAction({}, data)).status;
  assert.equal(await run(), "error");
  data.set("station", "main");
  assert.equal(await run(), "success");
  data.set("from_status", "cooking");
  data.set("to_status", "ready");
  assert.equal(await run(), "error");
  staff.demoRole = "cook";
  assert.equal(await run(), "success");
  assert.deepEqual(transitions, ["cooking", "ready"]);
});

test("reconciliation can only be removed in the demo manager's selected location", async () => {
  const staff = { role: "manager", demoRole: "manager", demoLocationId: "north", id: null, legacy: false };
  const id = "11111111-1111-4111-8111-111111111111";
  const destinations = [];
  let writes = 0;
  const transaction = async strings => {
    if (strings.join("").includes("for update of link")) return [{ id, location_id: "north", receipt_id: id, order_id: id }];
    writes++;
    return [];
  };
  transaction.json = value => value;
  const { removeSaleReconciliationAction } = loadTypeScript("src/app/admin/integrations/evotor/reconciliation/actions.ts", {
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect: url => { destinations.push(url); throw new Error("NEXT_REDIRECT"); } },
    "@/lib/admin-auth": { getCurrentStaff: async () => staff },
    "@/lib/postgres/server": { getPostgresSql: () => ({ begin: fn => fn(transaction) }) }
  });
  const remove = () => removeSaleReconciliationAction(new Map([["link_id", id]]));
  for (const location of ["south", undefined]) {
    staff.demoLocationId = location;
    await assert.rejects(remove(), /NEXT_REDIRECT/);
    assert.match(destinations.at(-1), /error=/);
    assert.equal(writes, 0);
  }
  staff.demoLocationId = "north";
  await assert.rejects(remove(), /NEXT_REDIRECT/);
  assert.match(destinations.at(-1), /removed=1/);
  assert.equal(writes, 3);
});
