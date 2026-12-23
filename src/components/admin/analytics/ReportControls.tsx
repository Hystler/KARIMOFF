"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { RussianDateRangePicker } from "@/components/admin/RussianDateRangePicker";
import type { AnalyticsFilters, AnalyticsOption } from "@/lib/analytics/types";
import { periods } from "./period-options";
import s from "./Reports.module.css";

export function CostControl({ current, choose }: { current: boolean; choose: (value: string) => void }) {
  return (
    <label className={s.inlineSelect}>
      Себестоимость
      <select
        aria-label="Себестоимость"
        value={current ? "current" : "historical"}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="historical">На дату продажи</option>
        <option value="current">В текущих ценах</option>
      </select>
    </label>
  );
}
export function ReportControls({
  filters,
  locations,
  withCost
}: {
  filters: AnalyticsFilters;
  locations: AnalyticsOption[];
  withCost: boolean;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const path = usePathname();
  const search = useSearchParams();
  function navigate(values: Record<string, string>) {
    const params = new URLSearchParams(search.toString());
    for (const [key, value] of Object.entries(values)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    start(() => router.push(path + "?" + params.toString(), { scroll: false }));
  }
  return (
    <fieldset disabled={pending} className={s.controls} aria-label="Параметры отчёта" aria-busy={pending}>
      <label className={s.inlineSelect}>
        Период
        <select
          aria-label="Период"
          value={filters.period}
          onChange={(e) => navigate({ period: e.target.value, from: "", to: "" })}
        >
          {periods.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {filters.period === "custom" && (
        <RussianDateRangePicker
          key={(filters.dateFrom ?? "") + "/" + (filters.dateTo ?? "")}
          from={filters.dateFrom ?? ""}
          to={filters.dateTo ?? ""}
          onApply={(from, to) => navigate({ from, to })}
        />
      )}
      {(locations.length > 1 || filters.location) && (
        <label className={s.inlineSelect}>
          Точка
          <select
            aria-label="Точка"
            value={filters.location ?? ""}
            onChange={(e) => navigate({ location: e.target.value })}
          >
            <option value="">Все точки</option>
            {filters.location && !locations.some((item) => item.value === filters.location) && (
              <option value={filters.location}>Недоступна</option>
            )}
            {locations.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {withCost && (
        <CostControl
          current={filters.foodCostBasis === "current"}
          choose={(value) => navigate({ cost: value })}
        />
      )}
      {pending && (
        <span role="status" className={s.muted}>
          Обновляем…
        </span>
      )}
    </fieldset>
  );
}
