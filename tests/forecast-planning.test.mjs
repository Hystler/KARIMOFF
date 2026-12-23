import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { calculateForecast, forecastCalendar, forecastDemandFactors, parseForecastTarget, simulateForecastScenario } = loadTypeScript("src/lib/analytics/forecast-math.ts");
const { addCalendarDays } = loadTypeScript("src/lib/analytics/periods.ts");
const { buildPurchasePlan } = loadTypeScript("src/lib/analytics/planning-math.ts");
const approx = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

function observation(date, fraction = 1) {
  return {
    date,
    channels: [
      { id: "pos_evotor", revenue: 40 * fraction, saleRevenue: 44 * fraction, orders: 4 * fraction, receipts: 4 * fraction },
      { id: "web", revenue: 60 * fraction, saleRevenue: 66 * fraction, orders: 6 * fraction, receipts: 0 }
    ],
    categories: [
      { id: "food", name: "Food", revenue: 90 * fraction, quantity: 9 * fraction, soldQuantity: 9 * fraction, saleRevenue: 99 * fraction },
      { id: "drink", name: "Drinks", revenue: 10 * fraction, quantity: 1 * fraction, soldQuantity: 1 * fraction, saleRevenue: 11 * fraction }
    ],
    historicalFoodCost: 30 * fraction, estimatedFoodCost: 0, uncoveredItemRevenue: 0, revenueWithoutItems: 0,
    historicalItemRevenueAbs: 100 * fraction, estimatedItemRevenueAbs: 0, totalItemRevenueAbs: 100 * fraction
  };
}

function forecastInput(overrides = {}) {
  const calendar = forecastCalendar(new Date("2026-12-16T09:00:00Z"));
  const days = [];
  for (let date = calendar.planHistoryFrom; date < calendar.today; date = addCalendarDays(date, 1)) days.push(observation(date));
  days.push(observation(calendar.today, .4));
  return {
    ...calendar, days, savedGoal: null, goalUpdatedAt: null, goalStorageAvailable: true, canSaveGoal: true,
    economics: { foodCostPercent: 30, acquiringPercent: 2, taxPercent: 5, miscPercent: 3,
      expenses: { rent: 250, payroll: 500, utilities: 100, marketing: 100, other: 50 } }, ...overrides
  };
}

const ingredient = (id, overrides = {}) => ({ id, name: id, unit: "g", wastePercent: 0, cost: 2,
  packageSize: 100, stock: 0, reserved: 0, minimum: 0, active: true, ...overrides });
const sale = (productId, weekday, quantity, composition) => ({ productId, name: productId, weekday, quantity, active: true, composition });
const line = (ingredientId, quantity, unit = "g") => ({ ingredientId, quantity, unit });
const params = { weekdaySamples: Array(7).fill(4), futureWeekdays: Array.from({ length: 366 }, (_, index) => (index + 1) % 7), horizon: 2, bufferDays: 0, recipes: [] };
const preorder = (productId, dayIndex, quantity, composition, extra = {}) => ({ productId, name: productId, dayIndex, quantity, active: true, composition, ...extra });

function variantData(overrides = {}) {
  return {
    ...params, ingredients: [ingredient("sauce")],
    sales: [sale("dish", 1, 4, [line("sauce",100)]), sale("dish",1,4,[line("sauce",200)]),
      sale("dish",2,4,[line("sauce",100)]), sale("dish",2,4,[line("sauce",200)])],
    preorders: [preorder("dish", 0, 1, [line("sauce",150)]), preorder("dish",1,4,[line("sauce",150)])], ...overrides
  };
}

test("goal scenario reconciles current partial day, monthly fixed costs, rolling forecast and per-day channel/category allocation", () => {
  const data = forecastInput();
  const before = JSON.stringify(data);
  const model = calculateForecast(data, 300);
  assert.equal(model.historyDays, 28);
  assert.equal(model.activeHistoryDays, 28);
  approx(model.margin, .6);
  approx(model.actual.revenue,1540);
  approx(model.actual.averageCheck,11);
  approx(model.actual.orders,154);
  approx(model.actual.receipts,61.6);
  approx(model.goalRevenue,1300/.6);
  approx(model.requiredRemainingRevenue,(1300-1540*.6)/.6);
  approx(model.expectedRemainingRevenue,1560);
  approx(model.projectedRevenue,3100);
  approx(model.projectedProfit,860);
  approx(model.projectedOrders,310);
  approx(model.projectedReceipts,124);
  approx(model.projectedAverageCheck,11);
  approx(model.days.reduce((sum, day) => sum + (day.planRevenue ?? 0),0),model.goalRevenue);
  approx(model.days.reduce((sum, day) => sum + (day.requiredAdditionalRevenue ?? 0),0),model.requiredRemainingRevenue);
  const today = model.days.find(day => day.state === "today");
  approx(today.projectedAdditionalRevenue,60);
  approx(today.projectedRevenue,100);
  approx(today.channels.reduce((sum,row)=>sum+(row.targetRevenue??0),0),today.requiredRevenue);
  approx(today.categories.reduce((sum,row)=>sum+(row.targetRevenue??0),0),today.requiredRevenue);
  approx(today.channels.reduce((sum,row)=>sum+(row.targetOrders??0),0),today.requiredOrders);
  assert.equal(model.days.filter(day=>day.state==="future").every(day=>day.actualRevenue===null),true);
  assert.equal(model.days.filter(day=>day.state==="closed").every(day=>day.requiredAdditionalRevenue===null),true);
  approx(forecastDemandFactors(model,[data.today],"baseline")[0],.6);
  approx(forecastDemandFactors(model,[data.today],"goal")[0],today.requiredAdditionalRevenue/100);
  assert.equal(forecastDemandFactors(model,[data.monthEnd],"goal")[0],1);
  assert.equal(JSON.stringify(data),before);
});

test("forecast seasonal scenario applies multipliers only to remaining demand and distinguishes OPEX from CAPEX", () => {
  const data = forecastInput();
  const model = calculateForecast(data, 300);
  const baseline = simulateForecastScenario(model, { additionalOpex: 0, capex: 0 });
  approx(baseline.revenue, model.projectedRevenue);
  approx(baseline.operating, model.projectedProfit);
  approx(baseline.orders, model.projectedOrders);
  const scenario = simulateForecastScenario(model, { seasonality: 50, trend: -20, additionalOpex: 100, capex: 300 });
  approx(scenario.multiplier, 1.2);
  approx(scenario.revenue, model.actual.revenue + model.expectedRemainingRevenue * 1.2);
  approx(scenario.operating, model.actual.contribution + model.expectedRemainingRevenue * 1.2 * .6 - 1100);
  approx(scenario.cash, scenario.operating - 300);
  approx(model.projectedProfit, 860);
  assert.equal(simulateForecastScenario(calculateForecast({...data, economics: null}, 300), { additionalOpex: 0, capex: 0 }).operating, null);
  assert.equal(simulateForecastScenario(calculateForecast({...data, days: []}, 300), { additionalOpex: 0, capex: 0 }).revenue, null);
});

test("history windows follow Moscow month boundaries and include closed zero-sale days", () => {
  const midnight = forecastCalendar(new Date("2026-12-31T21:30:00Z"));
  assert.equal(midnight.today,"2027-01-01");
  assert.equal(midnight.monthStart,"2027-01-01");
  assert.equal(midnight.monthEnd,"2027-02-01");
  const data=forecastInput();
  const excludedDay=addCalendarDays(data.today,-7);
  data.days=data.days.filter(row=>row.date!==excludedDay);
  const model=calculateForecast(data,300);
  assert.equal(model.activeHistoryDays,27);
  approx(model.history.revenue,2700);
  const futureWednesday=model.days.find(row=>row.date===addCalendarDays(data.today,7));
  approx(futureWednesday.projectedRevenue,75);
});

test("historical, estimate and missing cost paths stay separate and channel commissions use their actual scope", () => {
  const data = forecastInput();
  const row = observation(data.today);
  row.channels = [
    {id:"pos_evotor",revenue:40,saleRevenue:40,orders:4,receipts:4},
    {id:"mobile",revenue:60,saleRevenue:60,orders:6,receipts:0}
  ];
  row.historicalFoodCost=7; row.estimatedFoodCost=12;
  row.uncoveredItemRevenue=30; row.revenueWithoutItems=10;
  row.historicalItemRevenueAbs=20; row.estimatedItemRevenueAbs=40; row.totalItemRevenueAbs=90;
  data.days=[row];
  const model=calculateForecast(data,300);
  approx(model.actual.fallbackFoodCost,12);
  approx(model.actual.foodCost,31);
  approx(model.actual.variableExpenses,8.8);
  approx(model.actual.contribution,60.2);
  assert.equal(model.historyAvailable,false);
  assert.equal(model.projectedRevenue,null);
  assert.equal(model.goalRevenue,null);
  assert.equal(model.goalDistributable,false);
});

test("missing economics and nonpositive margins avoid fabricated profit goals while actual revenue remains available", () => {
  const data=forecastInput({economics:null});
  const model=calculateForecast(data,300);
  assert.equal(model.projectedProfit,null);
  assert.equal(model.requiredRemainingRevenue,null);
  approx(model.projectedRevenue,3100);
  const badEconomics=forecastInput();
  badEconomics.economics.taxPercent=100;
  assert.equal(calculateForecast(badEconomics,300).requiredRemainingRevenue,null);
  assert.equal(calculateForecast(badEconomics,300).goalRevenue,null);
  assert.equal(parseForecastTarget("0"),0);
  assert.equal(parseForecastTarget("300 000,50"),300000.5);
  assert.equal(parseForecastTarget("10 000 000 000,01"),null);
  for (const invalid of ["-1","", "1e5", "0.001", {}, null]) assert.equal(parseForecastTarget(invalid),null);
});

test("confirmed preorders replace the product-day share of ordinary variants, with only excess demand added", () => {
  const input=variantData();
  const before=JSON.stringify(input);
  const plan=buildPurchasePlan(input);
  approx(plan.products.reduce((sum,row)=>sum+row.forecast,0),6);
  approx(plan.rows[0].demand,900);
  assert.equal(plan.confirmedUnits,5);
  assert.equal(plan.coveredConfirmedUnits,5);
  assert.equal(plan.preorderUplift,2);
  assert.equal(plan.totalUnits,16);
  assert.equal(plan.totalRevenue,0,"Expected bookings must not become historical revenue");
  const scaled=buildPurchasePlan({...input,futureFactors:Array(366).fill(2)});
  approx(scaled.products.reduce((sum,row)=>sum+row.forecast,0),8);
  approx(scaled.rows[0].demand,1200);
  assert.equal(scaled.preorderUplift,0);
  assert.equal(scaled.confirmedUnits,5);
  assert.equal(JSON.stringify(input),before);
});

test("preorder demand is date-specific, works without sales history and carries missing recipe coverage", () => {
  const input=variantData({sales:[],horizon:1,bufferDays:1,preorders:[preorder("new",1,3,[line("sauce",50)]),preorder("unknown",0,2,[],{recipeIssue:"missing"}),preorder("far",30,50,[],{recipeIssue:"far"})]});
  const plan=buildPurchasePlan(input);
  assert.equal(plan.confirmedUnits,2);
  assert.equal(plan.confirmedUnitsWithBuffer,5);
  assert.equal(plan.coveredConfirmedUnits,0);
  assert.equal(plan.coveredConfirmedUnitsWithBuffer,3);
  assert.equal(plan.coverage,null);
  assert.equal(plan.rows[0].demand,0);
  assert.equal(plan.rows[0].target,150);
  assert.equal(plan.budgetComplete,false);
  assert.ok(!plan.products.some(row=>row.id==="far"));
});

test("whole production batches decompose shared nested raw requirements once, preserving recorded stock", () => {
  const sales=Array.from({length:7},(_,day)=>sale("dish",day,4,[line("prepared",100),line("intermediate",50),line("raw",20)]));
  const input={...params,horizon:7,sales,ingredients:[ingredient("prepared",{stock:100,minimum:100}),ingredient("intermediate",{stock:200}),ingredient("raw",{stock:100,packageSize:1000,wastePercent:0})],
    productionRecipes:[{id:"prepared-card",name:"Prepared",outputIngredientId:"prepared",outputQuantity:300,outputUnit:"g",minutesPerBatch:15,portionsPerBatch:10,components:[line("intermediate",200)]},
      {id:"intermediate-card",name:"Intermediate",outputIngredientId:"intermediate",outputQuantity:.5,outputUnit:"kg",minutesPerBatch:10,portionsPerBatch:null,components:[line("raw",600)]}]};
  const before=JSON.stringify(input);
  const plan=buildPurchasePlan(input);
  const prepared=plan.production.find(row=>row.ingredientId==="prepared");
  const intermediate=plan.production.find(row=>row.ingredientId==="intermediate");
  assert.equal(prepared.batches,3);
  assert.equal(prepared.output,900);
  assert.equal(prepared.portions,30);
  assert.equal(prepared.minutes,45);
  assert.equal(intermediate.batches,2);
  assert.equal(intermediate.output,1000);
  assert.equal(intermediate.raw[0].quantity,1200);
  assert.equal(plan.rows.find(row=>row.id==="prepared").purchase,0);
  assert.equal(plan.rows.find(row=>row.id==="intermediate").target,950);
  assert.equal(plan.rows.find(row=>row.id==="intermediate").purchase,0);
  assert.equal(plan.rows.find(row=>row.id==="raw").target,1340);
  assert.equal(plan.rows.find(row=>row.id==="raw").purchase,2000);
  assert.equal(plan.knownBudget,4000);
  assert.equal(plan.budgetComplete,true);
  assert.equal(JSON.stringify(input),before);
});

test("production input quantities already represent raw material and invalid or cyclic maps require review", () => {
  const input={...params,horizon:1,sales:[sale("dish",1,4,[line("prepared",100)])], ingredients:[ingredient("prepared"),ingredient("raw",{wastePercent:40})],
    productionRecipes:[{id:"card",name:"Prepared",outputIngredientId:"prepared",outputQuantity:100,outputUnit:"g",minutesPerBatch:15,portionsPerBatch:null,components:[line("raw",200)]}]};
  const plan=buildPurchasePlan(input);
  assert.equal(plan.rows.find(row=>row.id==="raw").demand,200);
  const bad=buildPurchasePlan({...input,productionRecipes:[{...input.productionRecipes[0],components:[line("raw",20,"pcs")]}]});
  assert.equal(bad.rows.find(row=>row.id==="prepared").purchase,null);
  assert.equal(bad.budgetComplete,false);
  const cycle=buildPurchasePlan({...input,productionRecipes:[input.productionRecipes[0],{id:"raw-card",name:"Raw",outputIngredientId:"raw",outputQuantity:50,outputUnit:"g",minutesPerBatch:10,portionsPerBatch:null,components:[line("prepared",30)]}]});
  assert.equal(cycle.budgetComplete,false);
  assert.equal(cycle.rows.find(row=>row.id==="prepared").purchase,null);
});

test("forecast report queries canonical metrics and goal writes are restricted to the current month and trusted roles", () => {
  const data=readFileSync("src/lib/analytics/forecast.ts","utf8");
  const planning=readFileSync("src/lib/analytics/planning.ts","utf8");
  const action=readFileSync("src/app/admin/analytics/forecast/actions.ts","utf8");
  const migration=readFileSync("database/migrations/20261223000300_forecast_goals.sql","utf8");
  assert.match(data,/canonical_analytics_sales/);
  assert.match(data,/getSaleFoodCostSql\("historical"\)/);
  assert.match(data,/cost_basis = 'historical'/);
  assert.match(data,/cost_basis = 'estimate'/);
  assert.match(data,/repeatable read, read only/);
  assert.match(planning,/b\.status = 'confirmed'/);
  assert.match(planning,/b\.starts_at >=/);
  assert.match(action,/isMaintenanceMode\(\) \|\| isStagingUiMode\(\)/);
  assert.match(action,/await assertTrustedRequestOrigin\(\)/);
  assert.match(action,/getAnalyticsScope/);
  assert.match(action,/scope\.locationIds !== null/);
  assert.match(action,/month !== forecastCalendar\(\)\.monthStart/);
  assert.match(migration,/enable row level security/i);
  assert.match(migration,/revoke all on public\.analytics_profit_goals from public/i);
});

test("saving a forecast goal validates the action independently of rendered controls and returns the persisted value", async () => {
  let scope={role:"owner",locationIds:null};
  let maintenance=false,staging=false,trusted=true;
  const writes=[],revalidations=[];
  const action=loadTypeScript("src/app/admin/analytics/forecast/actions.ts",{
    "next/cache":{revalidatePath:path=>revalidations.push(path)},
    "@/lib/analytics/permissions":{getAnalyticsScope:async()=>scope},
    "@/lib/analytics/forecast-math":{forecastCalendar,parseForecastTarget},
    "@/lib/maintenance":{isMaintenanceMode:()=>maintenance},
    "@/lib/staging-ui-mode":{isStagingUiMode:()=>staging},
    "@/lib/security/csrf":{assertTrustedRequestOrigin:async()=>{if(!trusted)throw new Error("untrusted");}},
    "@/lib/postgres/server":{getPostgresSql:()=>async (_strings,month,target)=>{
      writes.push({month,target}); return [{target,updatedAt:new Date("2026-12-23T12:00:00Z")}];
    }}
  });
  const idle={status:"idle",message:"",target:null,updatedAt:null};
  const form=(target,month=forecastCalendar().monthStart)=>{
    const data=new FormData();data.set("month",month);data.set("targetProfit",target);return data;
  };
  scope={role:"manager",locationIds:["pos:some"]};
  assert.equal((await action.saveForecastGoalAction(idle,form("300000"))).status,"error");
  scope={role:"admin",locationIds:null};
  maintenance=true;
  assert.equal((await action.saveForecastGoalAction(idle,form("300000"))).status,"error");
  maintenance=false;staging=true;
  assert.equal((await action.saveForecastGoalAction(idle,form("300000"))).status,"error");
  staging=false;trusted=false;
  assert.equal((await action.saveForecastGoalAction(idle,form("300000"))).status,"error");
  trusted=true;
  assert.equal((await action.saveForecastGoalAction(idle,form("300000","2025-01-01"))).status,"error");
  assert.equal((await action.saveForecastGoalAction(idle,form("abc"))).status,"error");
  assert.equal(writes.length,0);
  const saved=await action.saveForecastGoalAction(idle,form("300 000,50"));
  assert.equal(saved.status,"success");
  assert.equal(saved.target,300000.5);
  assert.equal(saved.updatedAt,"2026-12-23T12:00:00.000Z");
  assert.deepEqual(writes,[{month:forecastCalendar().monthStart,target:300000.5}]);
  assert.deepEqual(revalidations,["/admin/analytics/forecast"]);
  const failed=await action.saveForecastGoalAction(saved,form("tbd"));
  assert.equal(failed.status,"error");
  assert.equal(failed.target,saved.target);
});

test("weekday-specific contribution and refund-only days affect the rolling result and remaining selling target", () => {
  const data=forecastInput();
  for (const row of data.days) {
    const weekday=new Date(`${row.date}T12:00:00Z`).getUTCDay();
    if (weekday===6) row.historicalFoodCost=60;
    if (weekday===0) {
      row.channels=[{id:"pos_evotor",revenue:-20,saleRevenue:0,orders:0,receipts:0}];
      row.categories=[{id:"food",name:"Food",revenue:-20,quantity:-2,soldQuantity:0,saleRevenue:0}];
      row.historicalFoodCost=-6;row.historicalItemRevenueAbs=20;row.totalItemRevenueAbs=20;
    }
  }
  const model=calculateForecast(data,300);
  approx(model.actual.revenue,1300);
  approx(model.actual.contribution,720);
  approx(model.expectedRemainingRevenue,1320);
  approx(model.projectedProfit,452);
  approx(model.remainingMargin,756/1360);
  approx(model.requiredRemainingRevenue,604/(756/1360));
  approx(model.goalRevenue,1348/(1500/2700));
  const sunday=model.days.find(day=>day.date==="2026-12-20");
  assert.equal(sunday.projectedRevenue,-20);
  assert.equal(sunday.requiredAdditionalRevenue,0);
  assert.equal(sunday.projectedOrders,0);
  approx(model.days.reduce((sum,day)=>sum+(day.requiredAdditionalRevenue??0),0),model.requiredRemainingRevenue);
});

test("a known website-only sales mix yields a zero POS receipt target", () => {
  const data=forecastInput();
  for (const row of data.days) {
    const sum=(key)=>row.channels.reduce((total,channel)=>total+channel[key],0);
    row.channels=[{id:"web",revenue:sum("revenue"),saleRevenue:sum("saleRevenue"),orders:sum("orders"),receipts:0}];
  }
  const model=calculateForecast(data,300);
  assert.equal(model.projectedReceipts,0);
  assert.ok(model.days.every(day=>day.planReceipts===0));
  assert.ok(model.days.filter(day=>day.state!=="closed").every(day=>day.requiredReceipts===0));
});

test("today's remaining demand is capped by the actual historical time-of-day pattern", () => {
  const data=forecastInput();
  for (const row of data.days) for (const channel of row.channels) channel.ordersAfterAsOfTime=0;
  const model=calculateForecast(data,700);
  const today=model.days.find(day=>day.state==="today");
  assert.equal(today.projectedAdditionalRevenue,0);
  assert.equal(today.requiredAdditionalRevenue,0);
  assert.equal(today.demandFactor,0);
  approx(today.projectedRevenue,today.actualRevenue);
  assert.ok(model.days.some(day=>day.state==="future" && day.requiredAdditionalRevenue>0));
  for (const row of data.days) for (const channel of row.channels) channel.ordersAfterAsOfTime=channel.orders*.25;
  const partial=calculateForecast(data,700).days.find(day=>day.state==="today");
  approx(partial.projectedAdditionalRevenue,25);
  approx(partial.demandFactor,.25);
});
