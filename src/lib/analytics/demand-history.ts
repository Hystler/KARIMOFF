import { addCalendarDays } from "./periods";

export type DemandObservation = { date: string; revenue: number; orders: number };
export type DemandAssumptions = { seasonality?: number; trend?: number };

export function demandMultiplier({ seasonality = 0, trend = 0 }: DemandAssumptions) {
  return Math.max(0, 1 + seasonality / 100) * Math.max(0, 1 + trend / 100);
}

export function analyzeDemandHistory(rows: DemandObservation[], endExclusive: string) {
  const from = addCalendarDays(endExclusive, -28);
  const midpoint = addCalendarDays(endExclusive, -14);
  const observations = new Map(rows.map((row) => [row.date, row]));
  const weeks = Array.from({ length: 7 }, (_, weekday) => ({ weekday, calendarDays: 0, activeDays: 0, revenue: 0, orders: 0 }));
  const periods = Array.from({ length: 2 }, () => ({ activeDays: 0, revenue: 0, orders: 0 }));
  let recordedDays = 0;
  for (let date = from; date < endExclusive; date = addCalendarDays(date, 1)) {
    const row = observations.get(date);
    if (row) recordedDays += 1;
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const day = weeks[weekday];
    const period = periods[date < midpoint ? 0 : 1];
    day.calendarDays += 1;
    for (const target of [day, period]) {
      target.activeDays += Number(Boolean(row && row.orders > 0));
      target.revenue += row?.revenue ?? 0;
      target.orders += row?.orders ?? 0;
    }
  }
  const [before, recent] = periods;
  const activeDays = before.activeDays + recent.activeDays;
  const totalOrders = before.orders + recent.orders;
  const enoughForTrend = before.activeDays >= 7 && recent.activeDays >= 7;
  const trendPercent = (current: number, baseline: number) => enoughForTrend && baseline > 0 ? (current / baseline - 1) * 100 : null;
  const weekdays = weeks.map((day) => ({ ...day, averageOrders: day.orders / day.calendarDays,
    averageRevenue: day.revenue / day.calendarDays, deviation: activeDays >= 14 && totalOrders > 0 ? (day.orders / day.calendarDays / (totalOrders / 28) - 1) * 100 : null }));
  return { from, midpoint, endExclusive, calendarDays: 28, recordedDays, activeDays, before, recent, weekdays,
    orderTrend: trendPercent(recent.orders, before.orders), revenueTrend: trendPercent(recent.revenue, before.revenue) };
}

export type DemandHistory = ReturnType<typeof analyzeDemandHistory>;
