import { addCalendarDays, addCalendarMonths, getDateKey, getZonedParts } from "./periods";
import { analyzeDemandHistory, demandMultiplier, type DemandAssumptions } from "./demand-history";

export const FORECAST_HISTORY_DAYS = 28;
export const DEFAULT_PROFIT_SCENARIO = 300_000;
export const MAX_PROFIT_TARGET = 10_000_000_000;

export type ForecastGoalState = { status: "idle" | "success" | "error"; message: string; target: number | null; updatedAt: string | null };

export type ForecastEconomics = {
  foodCostPercent: number;
  acquiringPercent: number;
  taxPercent: number;
  miscPercent: number;
  expenses: { rent: number; payroll: number; utilities: number; marketing: number; other: number };
};

export type ForecastChannelObservation = { id: string; revenue: number; saleRevenue: number; orders: number; receipts: number; ordersAfterAsOfTime?: number };
export type ForecastCategoryObservation = { id: string; name: string; revenue: number; quantity: number; soldQuantity: number; saleRevenue: number };
export type ForecastDayObservation = {
  date: string;
  channels: ForecastChannelObservation[];
  categories: ForecastCategoryObservation[];
  historicalFoodCost: number;
  estimatedFoodCost: number;
  uncoveredItemRevenue: number;
  revenueWithoutItems: number;
  historicalItemRevenueAbs: number;
  estimatedItemRevenueAbs: number;
  totalItemRevenueAbs: number;
};

export type ForecastData = {
  today: string;
  monthStart: string;
  monthEnd: string;
  historyFrom: string;
  planHistoryFrom: string;
  updatedAt: string;
  elapsedToday: number;
  days: ForecastDayObservation[];
  economics: ForecastEconomics | null;
  savedGoal: number | null;
  goalUpdatedAt: string | null;
  goalStorageAvailable: boolean;
  canSaveGoal: boolean;
};

type Totals = {
  revenue: number; saleRevenue: number; orders: number; receipts: number;
  historicalFoodCost: number; estimatedFoodCost: number; uncoveredItemRevenue: number; revenueWithoutItems: number;
  totalItemRevenueAbs: number; historicalItemRevenueAbs: number; estimatedItemRevenueAbs: number;
  acquiringRevenue: number; timeProfileOrders: number; ordersAfterAsOfTime: number;
};

export type ForecastActualTotals = Totals & {
  averageCheck: number | null;
  foodCost: number | null;
  fallbackFoodCost: number | null;
  variableExpenses: number | null;
  contribution: number | null;
};

type DailyProfile = { totals: Totals; channels: ForecastChannelObservation[]; categories: ForecastCategoryObservation[]; samples: number };

type ForecastChannelPlan = {
  id: string; actualRevenue: number | null; actualOrders: number | null; actualReceipts: number | null;
  targetRevenue: number | null; targetOrders: number | null; targetReceipts: number | null; averageCheck: number | null;
};

type ForecastCategoryPlan = {
  id: string; name: string; actualRevenue: number | null; actualQuantity: number | null;
  targetRevenue: number | null; targetQuantity: number | null; averagePrice: number | null;
};

export type ForecastDay = {
  date: string; state: "closed" | "today" | "future";
  planRevenue: number | null; planOrders: number | null; planReceipts: number | null;
  actualRevenue: number | null; actualOrders: number | null; actualReceipts: number | null; actualAverageCheck: number | null;
  projectedRevenue: number | null; projectedOrders: number | null; projectedReceipts: number | null;
  requiredRevenue: number | null; requiredOrders: number | null; requiredReceipts: number | null;
  requiredAdditionalRevenue: number | null; projectedAdditionalRevenue: number | null;
  expectedAverageCheck: number | null;
  demandFactor: number; goalDemandFactor: number | null;
  channels: ForecastChannelPlan[]; categories: ForecastCategoryPlan[];
};

export function forecastCalendar(now = new Date()) {
  const today = getDateKey(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = addCalendarMonths(monthStart, 1);
  const time = getZonedParts(now);
  return {
    today, monthStart, monthEnd, updatedAt: now.toISOString(),
    historyFrom: addCalendarDays(today, -FORECAST_HISTORY_DAYS),
    planHistoryFrom: addCalendarDays(monthStart, -FORECAST_HISTORY_DAYS),
    elapsedToday: (time.hour * 3600 + time.minute * 60 + time.second) / 86400
  };
}

export function parseForecastTarget(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim().replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const amount = Number(text);
  return Number.isFinite(amount) && amount >= 0 && amount <= MAX_PROFIT_TARGET ? amount : null;
}

function calendarDays(from: string, end: string) {
  const dates: string[] = [];
  for (let date = from; date < end; date = addCalendarDays(date, 1)) dates.push(date);
  return dates;
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const safeDiv = (numerator: number, denominator: number) => denominator > 0 ? numerator / denominator : null;
const nonnegative = (value: number) => Math.max(0, value);
const cappedUnitFraction = (value: number) => Math.max(0, Math.min(1, value));

export function remainingDemandFraction(input: { expectedOrders: number; actualOrders: number; timeProfileOrders: number; ordersAfterAsOfTime: number }) {
  if (input.expectedOrders <= 0) return 0;
  const remainingVolume = cappedUnitFraction(1 - input.actualOrders / input.expectedOrders);
  const remainingTime = input.timeProfileOrders > 0 ? cappedUnitFraction(input.ordersAfterAsOfTime / input.timeProfileOrders) : remainingVolume;
  return Math.min(remainingVolume, remainingTime);
}

function zeroTotals(): Totals {
  return {
    revenue: 0, saleRevenue: 0, orders: 0, receipts: 0, historicalFoodCost: 0, estimatedFoodCost: 0,
    uncoveredItemRevenue: 0, revenueWithoutItems: 0, totalItemRevenueAbs: 0, historicalItemRevenueAbs: 0,
    estimatedItemRevenueAbs: 0, acquiringRevenue: 0, timeProfileOrders: 0, ordersAfterAsOfTime: 0
  };
}

function summarize(rows: ForecastDayObservation[], samples: number): DailyProfile {
  const totals = zeroTotals();
  const channels = new Map<string, ForecastChannelObservation>();
  const categories = new Map<string, ForecastCategoryObservation>();
  for (const row of rows) {
    totals.historicalFoodCost += row.historicalFoodCost;
    totals.estimatedFoodCost += row.estimatedFoodCost;
    totals.uncoveredItemRevenue += row.uncoveredItemRevenue;
    totals.revenueWithoutItems += row.revenueWithoutItems;
    totals.historicalItemRevenueAbs += row.historicalItemRevenueAbs;
    totals.estimatedItemRevenueAbs += row.estimatedItemRevenueAbs;
    totals.totalItemRevenueAbs += row.totalItemRevenueAbs;
    for (const channel of row.channels) {
      totals.revenue += channel.revenue;
      totals.saleRevenue += channel.saleRevenue;
      totals.orders += channel.orders;
      totals.receipts += channel.receipts;
      if (channel.ordersAfterAsOfTime !== undefined) {
        totals.timeProfileOrders += channel.orders;
        totals.ordersAfterAsOfTime += channel.ordersAfterAsOfTime;
      }
      if (channel.id === "pos_evotor" || channel.id === "web") totals.acquiringRevenue += channel.revenue;
      const previous = channels.get(channel.id) ?? { id: channel.id, revenue: 0, saleRevenue: 0, orders: 0, receipts: 0 };
      previous.revenue += channel.revenue;
      previous.saleRevenue += channel.saleRevenue;
      previous.orders += channel.orders;
      previous.receipts += channel.receipts;
      channels.set(channel.id, previous);
    }
    for (const category of row.categories) {
      const previous = categories.get(category.id) ?? { id: category.id, name: category.name, revenue: 0, quantity: 0, soldQuantity: 0, saleRevenue: 0 };
      previous.revenue += category.revenue;
      previous.saleRevenue += category.saleRevenue;
      previous.quantity += category.quantity;
      previous.soldQuantity += category.soldQuantity;
      categories.set(category.id, previous);
    }
  }
  return { totals, channels: [...channels.values()], categories: [...categories.values()], samples };
}

function profilesFor(data: ForecastData, from: string, end: string) {
  const dates = calendarDays(from, end);
  const rows = data.days.filter((row) => row.date >= from && row.date < end);
  const overall = summarize(rows, dates.length);
  const weekdays = Array.from({ length: 7 }, (_, day) => summarize(
    rows.filter((row) => weekday(row.date) === day), dates.filter((date) => weekday(date) === day).length
  ));
  return { overall, weekdays };
}

function economicsFor(totals: Totals, economics: ForecastEconomics | null): ForecastActualTotals {
  const fallbackFoodCost = economics ? (totals.uncoveredItemRevenue + totals.revenueWithoutItems) * economics.foodCostPercent / 100 : null;
  const foodCost = fallbackFoodCost === null ? null : totals.historicalFoodCost + totals.estimatedFoodCost + fallbackFoodCost;
  const variableExpenses = economics ? (totals.acquiringRevenue * economics.acquiringPercent + totals.revenue * (economics.taxPercent + economics.miscPercent)) / 100 : null;
  return {
    ...totals, averageCheck: safeDiv(totals.saleRevenue, totals.orders), foodCost, fallbackFoodCost, variableExpenses,
    contribution: foodCost === null || variableExpenses === null ? null : totals.revenue - foodCost - variableExpenses
  };
}

function contributionRate(totals: ForecastActualTotals) {
  return totals.contribution === null ? null : safeDiv(totals.contribution, totals.revenue);
}

function expectedDayValue(profile: DailyProfile, field: "revenue" | "orders" | "receipts") {
  if (profile.samples <= 0) return 0;
  return (field === "revenue" ? profile.totals[field] : nonnegative(profile.totals[field])) / profile.samples;
}

function selectProfile(profiles: ReturnType<typeof profilesFor>, date: string) {
  const day = profiles.weekdays[weekday(date)];
  // A weekday without any completed orders stays a zero-demand day. Overall mix is
  // available for a manual target only where comparable weekday history is absent.
  return day.samples > 0 ? day : profiles.overall;
}

function shares(revenue: number | null, positiveWeight: number, denominator: number) {
  if (revenue === 0) return 0;
  return revenue === null || denominator <= 0 ? null : revenue * nonnegative(positiveWeight) / denominator;
}

function expectedContribution(profile: DailyProfile, economics: ForecastEconomics | null) {
  const contribution = economicsFor(profile.totals, economics).contribution;
  return contribution === null ? null : profile.samples > 0 ? contribution / profile.samples : 0;
}

function expectedMix(days: { revenue: number; contribution: number | null }[]) {
  const revenue = days.reduce((sum, day) => sum + day.revenue, 0);
  const positiveRevenue = days.reduce((sum, day) => sum + nonnegative(day.revenue), 0);
  if (days.some((day) => day.contribution === null)) return { revenue, positiveRevenue, contribution: null, tailContribution: null, margin: null };
  const contribution = days.reduce((sum, day) => sum + (day.contribution ?? 0), 0);
  // Refund-only or zero-revenue days may still affect the month's result, but
  // selling targets can only be allocated against positive historical demand.
  const tailContribution = days.reduce((sum, day) => sum + (day.revenue <= 0 ? day.contribution ?? 0 : 0), 0);
  return { revenue, positiveRevenue, contribution, tailContribution, margin: safeDiv(contribution - tailContribution, positiveRevenue) };
}

function receiptsFor(revenue: number | null, totals: Totals) {
  if (revenue === 0) return 0;
  return revenue === null || totals.revenue <= 0 ? null : revenue * totals.receipts / totals.revenue;
}

function quantityFor(revenue: number | null, historyRevenue: number, historyQuantity: number) {
  if (revenue === null || historyRevenue <= 0 || historyQuantity <= 0) return null;
  return revenue / (historyRevenue / historyQuantity);
}

function channelPlans(actual: DailyProfile, history: DailyProfile, revenueTarget: number | null, existingActual: boolean, includeActual: boolean) {
  const byId = new Map(actual.channels.map((row) => [row.id, row]));
  const allocation = new Map(history.channels.map((row) => [row.id, row]));
  const denominator = history.channels.reduce((sum, row) => sum + nonnegative(row.revenue), 0);
  return [...new Set([...allocation.keys(), ...byId.keys()])].map((id): ForecastChannelPlan => {
    const observed = byId.get(id);
    const expected = allocation.get(id);
    const amount = shares(revenueTarget, expected?.revenue ?? 0, denominator);
    const orders = amount === 0 ? 0 : quantityFor(amount, expected?.revenue ?? 0, expected?.orders ?? 0);
    const targetReceipts = id === "pos_evotor" ? orders : 0;
    return {
      id, actualRevenue: existingActual ? observed?.revenue ?? 0 : null, actualOrders: existingActual ? observed?.orders ?? 0 : null,
      actualReceipts: existingActual ? observed?.receipts ?? 0 : null,
      targetRevenue: amount === null ? null : amount + (includeActual ? observed?.revenue ?? 0 : 0),
      targetOrders: orders === null ? null : orders + (includeActual ? observed?.orders ?? 0 : 0),
      targetReceipts: targetReceipts === null ? null : targetReceipts + (includeActual ? observed?.receipts ?? 0 : 0),
      averageCheck: safeDiv(expected?.saleRevenue ?? 0, expected?.orders ?? 0)
    };
  }).sort((a, b) => (b.targetRevenue ?? b.actualRevenue ?? 0) - (a.targetRevenue ?? a.actualRevenue ?? 0));
}

function categoryPlans(actual: DailyProfile, history: DailyProfile, revenueTarget: number | null, existingActual: boolean, includeActual: boolean) {
  const byId = new Map(actual.categories.map((row) => [row.id, row]));
  const allocation = new Map(history.categories.map((row) => [row.id, row]));
  const denominator = history.categories.reduce((sum, row) => sum + nonnegative(row.revenue), 0);
  return [...new Set([...allocation.keys(), ...byId.keys()])].map((id): ForecastCategoryPlan => {
    const observed = byId.get(id);
    const expected = allocation.get(id);
    const amount = shares(revenueTarget, expected?.revenue ?? 0, denominator);
    const quantity = id === "other:revenue" ? null : amount === 0 ? 0 : quantityFor(amount, expected?.revenue ?? 0, expected?.soldQuantity ?? 0);
    return {
      id, name: expected?.name ?? observed?.name ?? id, actualRevenue: existingActual ? observed?.revenue ?? 0 : null,
      actualQuantity: existingActual && id !== "other:revenue" ? observed?.quantity ?? 0 : null,
      targetRevenue: amount === null ? null : amount + (includeActual ? observed?.revenue ?? 0 : 0),
      targetQuantity: quantity === null ? null : quantity + (includeActual ? observed?.quantity ?? 0 : 0),
      averagePrice: safeDiv(expected?.saleRevenue ?? 0, expected?.soldQuantity ?? 0)
    };
  }).sort((a, b) => (b.targetRevenue ?? b.actualRevenue ?? 0) - (a.targetRevenue ?? a.actualRevenue ?? 0));
}

export function calculateForecast(data: ForecastData, targetProfit: number | null) {
  const dates = calendarDays(data.monthStart, data.monthEnd);
  const daysByDate = new Map(data.days.map((row) => [row.date, row]));
  const rolling = profilesFor(data, data.historyFrom, data.today);
  const planSamples = profilesFor(data, data.planHistoryFrom, data.monthStart);
  const planHistoryAvailable = planSamples.overall.totals.orders > 0 && planSamples.overall.totals.revenue > 0;
  const historyAvailable = rolling.overall.totals.orders > 0 && rolling.overall.totals.revenue > 0;
  const baseline = planHistoryAvailable ? planSamples : rolling;
  const history = economicsFor(rolling.overall.totals, data.economics);
  const monthToDate = data.days.filter((day) => day.date >= data.monthStart && day.date <= data.today);
  const actual = economicsFor(summarize(monthToDate, 1).totals, data.economics);
  const fixedExpenses = data.economics ? Object.values(data.economics.expenses).reduce((sum, value) => sum + value, 0) : null;
  const margin = contributionRate(history);
  const target = targetProfit !== null && Number.isFinite(targetProfit) && targetProfit >= 0 && targetProfit <= MAX_PROFIT_TARGET ? targetProfit : null;
  const originalProfiles = dates.map((date) => selectProfile(baseline, date));
  const originalMix = expectedMix(originalProfiles.map((profile) => ({ revenue: expectedDayValue(profile, "revenue"), contribution: expectedContribution(profile, data.economics) })));
  const initialMargin = originalMix.margin;
  const goalRevenue = target !== null && fixedExpenses !== null && initialMargin !== null && initialMargin > 0 && originalMix.tailContribution !== null
    ? nonnegative(target + fixedExpenses - originalMix.tailContribution) / initialMargin : null;
  const originalWeights = originalProfiles.map((profile) => nonnegative(expectedDayValue(profile, "revenue")));
  const originalWeightTotal = originalMix.positiveRevenue;
  const scheduled = dates.map((date) => {
    const observed = summarize(daysByDate.has(date) ? [daysByDate.get(date)!] : [], 1);
    const profile = selectProfile(rolling, date);
    const remainingFraction = date < data.today ? 0 : date > data.today ? 1 : (() => {
      const expectedOrders = expectedDayValue(profile, "orders");
      if (expectedOrders > 0) {
        return remainingDemandFraction({ expectedOrders, actualOrders: observed.totals.orders,
          timeProfileOrders: profile.totals.timeProfileOrders, ordersAfterAsOfTime: profile.totals.ordersAfterAsOfTime });
      }
      // Keep anticipated refunds on refund-only days, without creating demand for food.
      return expectedDayValue(profile, "revenue") < 0 ? 1 - data.elapsedToday : 0;
    })();
    const contribution = expectedContribution(profile, data.economics);
    return { date, observed, profile, remainingFraction, expectedRevenue: expectedDayValue(profile, "revenue") * remainingFraction,
      expectedContribution: contribution === null ? null : contribution * remainingFraction };
  });
  const remainingMix = expectedMix(scheduled.map((day) => ({ revenue: day.expectedRevenue, contribution: day.expectedContribution })));
  // Preserve refund-only profiles when changing future demand. The existing
  // operational forecast and purchase-plan inputs continue to use the same profiles.
  const remainingEconomics = (positive: boolean) => {
    let revenue = 0, orders = 0, foodCost = 0, variableExpenses = 0;
    for (const day of scheduled) {
      if (!(day.remainingFraction > 0) || (day.expectedRevenue > 0) !== positive) continue;
      const profile = economicsFor(day.profile.totals, data.economics);
      const multiplier = day.profile.samples > 0 ? day.remainingFraction / day.profile.samples : 0;
      revenue += day.expectedRevenue;
      orders += profile.orders * multiplier;
      foodCost += (profile.foodCost ?? 0) * multiplier;
      variableExpenses += (profile.variableExpenses ?? 0) * multiplier;
    }
    return { revenue, orders, foodCost: data.economics ? foodCost : null, variableExpenses: data.economics ? variableExpenses : null };
  };
  const expectedRemainingRevenue = remainingMix.revenue;
  const remainingWeight = remainingMix.positiveRevenue;
  const remainingMargin = remainingMix.margin ?? margin;
  const contributionNeeded = target !== null && fixedExpenses !== null && actual.contribution !== null && remainingMix.tailContribution !== null
    ? target + fixedExpenses - actual.contribution - remainingMix.tailContribution : null;
  const requiredRemainingRevenue = contributionNeeded === null ? null : contributionNeeded <= 0 ? 0
    : remainingMargin !== null && remainingMargin > 0 ? contributionNeeded / remainingMargin : null;
  const canDistribute = requiredRemainingRevenue === 0 || (requiredRemainingRevenue !== null && remainingWeight > 0);
  const days: ForecastDay[] = scheduled.map(({ date, observed, profile, remainingFraction, expectedRevenue }, index) => {
    const state = date < data.today ? "closed" : date === data.today ? "today" : "future";
    const existingActual = state !== "future";
    const { totals } = observed;
    const originalProfile = originalProfiles[index];
    const plannedRevenue = shares(goalRevenue, originalWeights[index], originalWeightTotal);
    const plannedOrders = plannedRevenue === 0 ? 0 : quantityFor(plannedRevenue, originalProfile.totals.revenue, originalProfile.totals.orders);
    const plannedReceipts = receiptsFor(plannedRevenue, originalProfile.totals);
    const additional = state === "closed" || !historyAvailable ? null : expectedRevenue;
    const requiredAdditional = state === "closed" || !canDistribute ? null : requiredRemainingRevenue === 0 ? 0
      : shares(requiredRemainingRevenue, expectedRevenue, remainingWeight);
    const requiredOrders = requiredAdditional === 0 ? 0 : quantityFor(requiredAdditional, profile.totals.revenue, profile.totals.orders);
    const requiredReceipts = receiptsFor(requiredAdditional, profile.totals);
    const baseRevenue = expectedDayValue(profile, "revenue");
    const targetBreakdown = state === "closed" ? plannedRevenue : requiredAdditional;
    const mixProfile = state === "closed" ? originalProfile : profile;
    return {
      date, state, planRevenue: plannedRevenue, planOrders: plannedOrders, planReceipts: plannedReceipts,
      actualRevenue: existingActual ? totals.revenue : null, actualOrders: existingActual ? totals.orders : null,
      actualReceipts: existingActual ? totals.receipts : null,
      actualAverageCheck: existingActual ? safeDiv(totals.saleRevenue, totals.orders) : null,
      projectedRevenue: state === "closed" ? totals.revenue : additional === null ? null : totals.revenue + additional,
      projectedOrders: state === "closed" ? totals.orders : historyAvailable ? totals.orders + expectedDayValue(profile, "orders") * remainingFraction : null,
      projectedReceipts: state === "closed" ? totals.receipts : historyAvailable ? totals.receipts + expectedDayValue(profile, "receipts") * remainingFraction : null,
      requiredRevenue: requiredAdditional === null ? null : totals.revenue + requiredAdditional,
      requiredOrders: requiredOrders === null ? null : totals.orders + requiredOrders,
      requiredReceipts: requiredReceipts === null ? null : totals.receipts + requiredReceipts,
      projectedAdditionalRevenue: additional, requiredAdditionalRevenue: requiredAdditional,
      expectedAverageCheck: safeDiv(mixProfile.totals.saleRevenue, mixProfile.totals.orders),
      demandFactor: remainingFraction, goalDemandFactor: requiredAdditional === null || baseRevenue <= 0 ? null : requiredAdditional / baseRevenue,
      channels: channelPlans(observed, mixProfile, targetBreakdown, existingActual, state === "today"),
      categories: categoryPlans(observed, mixProfile, targetBreakdown, existingActual, state === "today")
    };
  });
  const projectedRevenue = historyAvailable ? actual.revenue + expectedRemainingRevenue : null;
  const projectedOrders = historyAvailable ? days.reduce((sum, day) => sum + (day.projectedOrders ?? 0), 0) : null;
  const projectedReceipts = historyAvailable ? days.reduce((sum, day) => sum + (day.projectedReceipts ?? 0), 0) : null;
  const projectedSaleRevenue = historyAvailable ? actual.saleRevenue + days.reduce((sum, day) => {
    const additionalOrders = (day.projectedOrders ?? 0) - (day.actualOrders ?? 0);
    return sum + additionalOrders * (day.expectedAverageCheck ?? 0);
  }, 0) : null;
  const projectedAverageCheck = projectedSaleRevenue === null || projectedOrders === null ? null : safeDiv(projectedSaleRevenue, projectedOrders);
  const projectedProfit = projectedRevenue !== null && actual.contribution !== null && remainingMix.contribution !== null && fixedExpenses !== null
    ? actual.contribution + remainingMix.contribution - fixedExpenses : null;
  const closedDays = dates.filter((date) => date < data.today).length;
  const accruedFixedExpenses = fixedExpenses === null ? null : fixedExpenses * (closedDays + data.elapsedToday) / dates.length;
  const actualOperatingResult = accruedFixedExpenses === null || actual.contribution === null ? null : actual.contribution - accruedFixedExpenses;
  const remainingDays = dates.length - closedDays;
  return {
    targetProfit: target, days, actual, history, fixedExpenses, accruedFixedExpenses, actualOperatingResult,
    historyAvailable, planHistoryAvailable, margin, initialMargin, remainingMargin, goalRevenue, requiredRemainingRevenue,
    expectedRemainingRevenue, projectedRevenue, projectedOrders, projectedReceipts, projectedAverageCheck, projectedProfit, remainingDays, closedDays,
    goalDistributable: canDistribute,
    requiredMonthRevenue: requiredRemainingRevenue === null ? null : actual.revenue + requiredRemainingRevenue + remainingMix.revenue - remainingWeight,
    goalGap: target === null || projectedProfit === null ? null : target - projectedProfit,
    requiredUpliftPercent: requiredRemainingRevenue === null || remainingWeight <= 0 ? null : (requiredRemainingRevenue / remainingWeight - 1) * 100,
    historicalCostCoverage: safeDiv(history.historicalItemRevenueAbs, history.totalItemRevenueAbs),
    estimatedCostCoverage: safeDiv(history.estimatedItemRevenueAbs, history.totalItemRevenueAbs),
    monthHistoricalCostCoverage: safeDiv(actual.historicalItemRevenueAbs, actual.totalItemRevenueAbs),
    demandHistory: analyzeDemandHistory(data.days.map((day) => ({ date: day.date,
      revenue: day.channels.reduce((sum, row) => sum + row.revenue, 0), orders: day.channels.reduce((sum, row) => sum + row.orders, 0) })), data.today),
    remainingSales: remainingEconomics(true),
    remainingOther: remainingEconomics(false),
    historyDays: rolling.overall.samples,
    activeHistoryDays: data.days.filter((day) => day.date >= data.historyFrom && day.date < data.today && day.channels.some((channel) => channel.orders > 0)).length
  };
}

export type ForecastModel = ReturnType<typeof calculateForecast>;

export type ForecastScenarioAssumptions = DemandAssumptions & { additionalOpex: number; capex: number };

export function simulateForecastScenario(model: ForecastModel, assumptions: ForecastScenarioAssumptions) {
  const multiplier = demandMultiplier(assumptions);
  const { actual, remainingSales: demand, remainingOther: other } = model;
  const sum = (actualValue: number | null, demandValue: number | null, otherValue: number | null) =>
    !model.historyAvailable || actualValue === null || demandValue === null || otherValue === null ? null : actualValue + demandValue * multiplier + otherValue;
  const revenue = sum(actual.revenue, demand.revenue, other.revenue);
  const foodCost = sum(actual.foodCost, demand.foodCost, other.foodCost);
  const variableOpex = sum(actual.variableExpenses, demand.variableExpenses, other.variableExpenses);
  const gross = revenue !== null && foodCost !== null ? revenue - foodCost : null;
  const contribution = gross !== null && variableOpex !== null ? gross - variableOpex : null;
  const fixedOpex = model.fixedExpenses === null ? null : model.fixedExpenses + assumptions.additionalOpex;
  const operating = contribution !== null && fixedOpex !== null ? contribution - fixedOpex : null;
  return { revenue, foodCost, variableOpex, gross, contribution, fixedOpex, operating,
    cash: operating === null ? null : operating - assumptions.capex, capex: assumptions.capex,
    orders: sum(actual.orders, demand.orders, other.orders), multiplier };
}

export function forecastDemandFactors(model: ForecastModel, dates: string[], basis: "baseline" | "goal") {
  const byDate = new Map(model.days.map((day) => [day.date, day]));
  return dates.map((date) => {
    const day = byDate.get(date);
    if (!day) return 1; // The current-month target does not change the following month's demand.
    return basis === "goal" ? day.goalDemandFactor ?? day.demandFactor : day.demandFactor;
  });
}
