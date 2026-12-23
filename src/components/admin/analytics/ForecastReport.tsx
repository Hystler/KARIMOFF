import { getForecastData } from "@/lib/analytics/forecast";
import { getForecastPlanningData } from "@/lib/analytics/planning";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "@/lib/analytics/types";
import { ForecastWorkspace } from "./ForecastWorkspace";
import styles from "./ForecastReport.module.css";

export async function ForecastReport({ scope }: { filters: AnalyticsFilters; range: AnalyticsRange; scope: AnalyticsScope }) {
  const now = new Date();
  const [finance, stock] = await Promise.allSettled([getForecastData(scope, now), getForecastPlanningData(scope, now)]);
  if (finance.status !== "fulfilled") {
    console.warn("analytics.forecast.unavailable");
    return <div className={styles.error} role="alert">Не удалось получить данные для прогноза. Обновите страницу и попробуйте ещё раз.</div>;
  }
  if (stock.status !== "fulfilled") console.warn("analytics.forecast.planning_unavailable");
  return <ForecastWorkspace key={finance.value.monthStart} data={finance.value} planning={stock.status === "fulfilled" ? stock.value : null} />;
}
