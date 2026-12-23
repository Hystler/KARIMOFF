import assert from "node:assert/strict";
import test from "node:test";
import postgres from "postgres";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const lib = (name) => loadTypeScript("src/lib/analytics/" + name + ".ts");
const { menuMatrix } = lib("menu-math");
const { ingredientExposure, simulateIngredient, simulatePurchaseChanges } = lib("sensitivity");
const { simulateBusiness, incomeStatement, reportCosts, summarizeTrade, baseChange } = lib("trade-math");
const { analyzeDemandHistory } = lib("demand-history");
const { comparisonMonths, interpretQuestion } = lib("advisor");
const { parseAnalyticsFilters, analyticsFiltersToParams } = lib("filters");
const { getAnalyticsRange } = lib("periods");
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, `${a} != ${b}`);

test("menu matrix uses unit contribution rather than total turnover and excludes incomplete recipes", () => {
  const dish = (name, sold, unitProfit, timed = 4) => ({
    name,
    category: "hot",
    sold,
    unitProfit,
    profit: unitProfit === null ? null : sold * unitProfit,
    minutes: 5,
    timed
  });
  const rows = [
    dish("A", 90, 130),
    dish("B", 100, 66),
    dish("C", 25, 193),
    dish("D", 16, 54, 2),
    dish("E", 300, null)
  ];
  const model = menuMatrix(rows, "hot");
  assert.equal(model.comparable, 4);
  assert.deepEqual(
    model.items.map((r) => r.segment),
    ["star", "volume", "hidden", "review", "unknown"]
  );
  near(model.items[1].profitPerMinute, 13.2);
  assert.equal(model.items[3].profitPerMinute, null);
  assert.equal(model.items[4].share, null);
  near(
    model.items.reduce((sum, r) => sum + r.share, 0),
    100
  );
  assert.equal(menuMatrix([rows[0]], "").items[0].segment, "unknown");
});

test("supplier sensitivity counts raw waste only once and compensates discounted sales per dish", () => {
  const line = (productId, quantity, amount, wasteIncluded, net) => ({
    productId,
    name: productId,
    quantity,
    active: true,
    revenue: net,
    composition: [{ ingredientId: "x", unit: "g", quantity: amount, wasteIncluded }]
  });
  const data = ingredientExposure(
    [line("a", 10, 90, false, 900), line("b", 5, 200, true, 500), line("a", 1, 80, true, null)],
    [{ id: "x", unit: "kg", cost: 630, wastePercent: 10, active: true }],
    new Map([
      ["a", 100],
      ["b", 100]
    ]),
    [1000, 500, 0]
  );
  assert.equal(data.skipped, 1);
  const raw = data.choices[0];
  near(raw.consumption, 2);
  near(raw.price, 630);
  near(simulateIngredient(raw, 730, "same").change, -200);
  const flat = simulateIngredient(raw, 730, "flat");
  assert.equal(flat.flat, 15);
  near(flat.change, 10);
  assert.ok(flat.lines.some((row) => row.change < 0));
  const recipe = simulateIngredient(raw, 730, "recipe");
  assert.deepEqual(
    recipe.lines.map((row) => row.extra).sort((a, b) => a - b),
    [12, 20]
  );
  assert.ok(recipe.lines.every((row) => row.change >= -1e-6));
  near(simulateIngredient(raw, 530, "recipe").change, 200);
  near(simulateIngredient(raw, 730, "manual", 10).change, -60);
});

test("multi-ingredient scenario sums costs and counts variants and discounts once", () => {
  const ingredient = (id, cost) => ({ id, name: id, unit: "kg", cost, wastePercent: 0, active: true });
  const sale = (productId, quantity, revenue, ingredients) => ({ productId, name: productId, quantity, active: true, revenue,
    composition: ingredients.map(([ingredientId, amount]) => ({ ingredientId, unit: "g", quantity: amount })) });
  const exposure = ingredientExposure([
    sale("a", 10, 800, [["x", 100], ["y", 200]]),
    sale("a", 5, 500, [["x", 100]]),
    sale("a", 5, 250, [["y", 200]]),
    sale("a", 8, 800, [["z", 100]]),
    sale("b", 10, 1000, [["x", 100]])
  ], [ingredient("x", 100), ingredient("y", 100), ingredient("z", 100)], new Map([["a", 100], ["b", 100]]), [1000, 500, 500, 800, 1000]);
  const changes = [{ id: "x", price: 200, unit: "кг" }, { id: "y", price: 80, unit: "кг" }];
  const model = simulatePurchaseChanges(exposure, changes, "flat");
  const a = model.lines.find((row) => row.id === "a");
  near(a.sold, 20);
  near(a.retained, 15.5);
  near(a.expense, 90);
  near(a.unitCost, 4.5);
  near(model.total, 190);
  near(model.flat, 8);
  near(model.added, 204);
  near(model.change, 14);
  const recipe = simulatePurchaseChanges(exposure, changes, "recipe");
  assert.equal(recipe.lines.find((row) => row.id === "a").extra, 6);
  assert.equal(recipe.lines.find((row) => row.id === "b").extra, 10);
  const decrease = simulatePurchaseChanges(exposure, [changes[1]], "flat");
  near(decrease.total, -60);
  near(decrease.flat, 0);
  near(decrease.change, 60);
  assert.equal(simulatePurchaseChanges(exposure, [{...changes[0], unit: "л"}], "manual", 20).lines.length, 0);
  assert.equal(simulatePurchaseChanges(exposure, [], "flat").change, 0);
  near(simulatePurchaseChanges(exposure, [changes[0]], "flat").change, simulateIngredient(exposure.choices.find((row) => row.id === "x"), 200, "flat").change);
});

test("delivery fee remains fixed on repricing, capex is excluded from operations, and break-even uses contribution", () => {
  const ledger = {
    channel: "web",
    sales: 10,
    deliveries: 2,
    deliveryFees: 200,
    covered: 2000,
    itemRevenue: 2000,
    turnover: 2000,
    costed: 2000,
    cost: 700,
    revenue: 2200,
    missing: 0,
    returned: 1,
    refunds: 100,
    discounts: 30,
    discounted: 1,
    discountKnown: 3,
    estimated: 0
  };
  const t = summarizeTrade([ledger]);
  const expenses = {
    ...reportCosts(null),
    courier: 50,
    packaging: 10,
    rent: 300,
    capex: 800,
    taxPercent: 10,
    acquiringWebPercent: 2
  };
  const base = incomeStatement(t, expenses);
  near(base.contribution, 1116);
  near(base.operating, 816);
  near(base.net, 16);
  near(base.breakEven, (2200 * 300) / 1116);
  const normal = simulateBusiness(t, expenses, baseChange, 30);
  near(normal.change, 0);
  assert.equal(normal.toMaintain, 10);
  const plus = simulateBusiness(t, expenses, { ...baseChange, price: 10 }, 30);
  near(plus.known, 2400);
  near(plus.change, 176);
  const second = simulateBusiness(
    t,
    expenses,
    { ...baseChange, second: true, ramp: 50, opening: 100, secondFixed: 304.375, salary: 304.375 },
    30
  );
  near(second.secondContribution, 258);
  near(second.operating, 774);
  near(second.cash, -126);
  assert.equal(second.orders, 15);
  assert.equal(second.staffOrders, 3);
  assert.equal(incomeStatement({ ...t, gross: -1000 }, expenses).breakEven, null);
  const seasonal = simulateBusiness(t, expenses, { ...baseChange, seasonality: 20, trend: -25, additionalOpex: 100, additionalCapex: 200 }, 30);
  near(seasonal.demandFactor, .9);
  near(seasonal.known, 1980);
  near(seasonal.contribution, 1116 * .9);
  near(seasonal.operating, 1116 * .9 - 400);
  near(seasonal.cash, seasonal.operating - 1000);
});

test("demand trend compares equal closed calendar windows and flags sparse observations", () => {
  const rows = Array.from({length: 28}, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, orders: i < 14 ? 10 : 15, revenue: i < 14 ? 1000 : 1200 }));
  const history = analyzeDemandHistory([...rows, { date: "2026-11-29", orders: 1000, revenue: 100000 }], "2026-11-29");
  near(history.orderTrend, 50);
  near(history.revenueTrend, 20);
  assert.equal(history.activeDays, 28);
  near(history.weekdays[0].averageOrders, 12.5);
  const sparse = analyzeDemandHistory(rows.slice(10), "2026-11-29");
  assert.equal(sparse.orderTrend, null);
  assert.equal(sparse.before.activeDays, 4);
  assert.equal(sparse.calendarDays, 28);
});

test("assistant supports the example questions and asks for clarification for ambiguous and unsupported actions", () => {
  const ingredients = [
    { name: "Фарш говяжий", id: "b" },
    { name: "Соус сырный", id: "s" },
    { name: "Соус чесночный", id: "g" }
  ];
  const ask = (question, today = "2026-12-23") => interpretQuestion(question, ingredients, today);
  assert.deepEqual(ask("Сколько фарша мне заказать до пятницы?").query, {
    kind: "stock",
    ingredient: "b",
    horizon: 3
  });
  assert.equal(ask("Сколько заказать говяжьего фарша до пятницы?", "2026-12-26").query.horizon, 7);
  assert.equal(ask("Сколько заказать фарша до пятницы?", "2026-12-25").query.horizon, 1);
  assert.equal(ask("Почему я заработал меньше, чем в прошлом месяце?").query.kind, "profit");
  assert.equal(ask("Какие блюда мне выгоднее убрать из меню?").query.kind, "menu");
  assert.equal(ask("Какая из моих точек эффективнее?").query.kind, "locations");
  assert.equal(ask("На сколько изменится прибыль, если я подниму цены на 7%?").query.percent, 7);
  assert.equal(ask("Снизим цены на 5 процентов?").query.percent, -5);
  assert.equal(ask("Сколько было заказов вчера?").query.kind, "yesterday");
  assert.equal(ask("Сколько фарша нужно купить до четверга?").query.horizon, 2);
  for (const text of [
    "Сколько соуса заказать до пятницы?",
    "Сколько заказать рыбы до завтра?",
    "Поднимем цены на 100%?",
    "Сколько говяжьего фарша заказать через 2 дня?",
    "Какой средний чек был вчера?",
    "Как приготовить блюдо?",
    "Что будет, если поднять цену на пасту на 7%?",
    "Поднимем трафик на 20%?",
    "Позвони курьеру"
  ])
    assert.ok(ask(text).help, text);
  assert.deepEqual(comparisonMonths("2024-03-31"), {
    previous: "2024-02-01",
    current: "2024-03-01",
    count: 29
  });
  assert.deepEqual(comparisonMonths("2027-01-01"), {
    previous: "2026-11-01",
    current: "2026-12-01",
    count: 30
  });
});

test("analytics validates calendar dates and carries only the explicit current valuation across links", () => {
  const current = parseAnalyticsFilters({
    period: "custom",
    from: "2024-02-29",
    to: "2024-02-30",
    cost: "current"
  });
  assert.equal(current.dateFrom, "2024-02-29");
  assert.equal(current.dateTo, null);
  assert.equal(analyticsFiltersToParams(current).get("cost"), "current");
  assert.equal(parseAnalyticsFilters({ cost: "wrong" }).foodCostBasis, "historical");
});

const db = process.env.REPORTS_TEST_DATABASE;
test(
  "PostgreSQL: all reports use the same sales, mapped terminal scope, historical rates and isolated stock",
  {
    skip: !db && "Requires a disposable local ACORE demo clone"
  },
  async () => {
    assert.match(db, /^acore_analytics_qa_\d+$/);
    assert.ok(process.env.PGHOST?.startsWith("/"));
    const sql = postgres({
      host: process.env.PGHOST,
      port: Number(process.env.PGPORT),
      username: process.env.PGUSER,
      database: db,
      max: 5,
      prepare: false
    });
    try {
      const deps = {
        "server-only": {},
        "@/lib/postgres/server": { getPostgresSql: () => sql },
        "@/lib/economics": { getAdminEconomicsSettings: () => null },
        "@/lib/management-result": loadTypeScript("src/lib/management-result.ts"),
        "./permissions": {}
      };
      const load = (name) => loadTypeScript("src/lib/analytics/" + name + ".ts", deps);
      const { financialInputs, loadTrade } = load("trade");
      const { loadMenu } = load("menu-report");
      const { loadLosses } = load("losses");
      const [params] =
        await sql`select (max(analytics_at) at time zone 'Europe/Moscow')::date::text as day from public.canonical_analytics_sales where analytics_included`;
      const input = {
        scope: { role: "owner", locationIds: null, cacheKey: "all" },
        filters: parseAnalyticsFilters({ period: "30d" }),
        range: getAnalyticsRange({ period: "30d", now: new Date(params.day + "T12:00Z") })
      };
      const [totals, perLocation, menu, losses] = await Promise.all([
        financialInputs(input),
        loadTrade(input, true),
        loadMenu(input),
        loadLosses(input)
      ]);
      const [expected] =
        await sql`select sum(net_revenue)::float8 as revenue, sum(refund_amount)::float8 as refunds,
      sum(discount_amount) filter(where sale_count_eligible and discount_data_available)::float8 as discounts
      from public.canonical_analytics_sales where analytics_included and analytics_at>=${input.range.from} and analytics_at<${input.range.to}`;
      near(totals.totals.revenue, expected.revenue);
      near(totals.totals.discounts, expected.discounts);
      near(totals.totals.refunds, expected.refunds);
      near(
        menu.rows.reduce((v, r) => v + r.profit, 0),
        totals.totals.gross
      );
      near(menu.rows.reduce((v, r) => v + r.revenue, 0) + totals.totals.deliveryFees, expected.revenue);
      near(
        perLocation.reduce((v, r) => v + r.revenue, 0),
        expected.revenue
      );
      assert.ok(losses.stock.some((row) => row.value > 0));
      assert.ok(losses.pauses.some((row) => row.potential > 0));
      assert.ok(losses.consumption.some((row) => row.excess > 0));
      assert.ok(losses.prices.rows.some((row) => row.effect > 0));
      const [location] =
        await sql`select 'order:location:'||location_id::text as key from public.evotor_stores where location_id is not null limit 1`;
      const limited = {
        ...input,
        scope: { role: "manager", locationIds: [location.key], cacheKey: "branch" }
      };
      const branch = await loadLosses(limited);
      assert.equal(branch.stock, null);
      assert.equal(branch.pauses, null);
      assert.ok(branch.financial.totals.sales > 0);
      near(
        branch.financial.totals.revenue,
        perLocation.filter((r) => r.locationId === location.key).reduce((sum, r) => sum + r.revenue, 0)
      );
      const other = perLocation.find((r) => r.locationId !== location.key).locationId;
      assert.equal(
        (await loadTrade({ ...limited, filters: { ...input.filters, location: other } })).length,
        0
      );
      assert.equal((await loadTrade({ ...limited, scope: { ...limited.scope, locationIds: [] } })).length, 0);
      const rollback = new Error("rollback menu availability example");
      await assert.rejects(
        sql.begin(async (tx) => {
          const [dish] = await tx`select id from public.products where is_active order by id limit 1`;
          await tx`update public.products set is_active=false where id=${dish.id}`;
          await tx`update public.products set is_active=false where id=${dish.id}`;
          const [pause] =
            await tx`select id from public.analytics_menu_pauses where product_id=${dish.id} and restored_at is null`;
          assert.ok(pause);
          await tx`update public.products set is_active=true where id=${dish.id}`;
          const [result] =
            await tx`select restored_at>=hidden_at as ok from public.analytics_menu_pauses where id=${pause.id}`;
          assert.ok(result.ok);
          throw rollback;
        }),
        (e) => e === rollback
      );
    } finally {
      await sql.end();
    }
  }
);
