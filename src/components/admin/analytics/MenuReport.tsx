import type { ReportContext } from "@/lib/analytics/workspace";
import { loadMenu } from "@/lib/analytics/menu-report";
import { loadExposure } from "@/lib/analytics/exposure";
import { MenuMatrix } from "./MenuMatrix";
import s from "./Reports.module.css";

export async function MenuReport(input: ReportContext) {
  const [{ rows, bucket }, exposure] = await Promise.all([loadMenu(input), loadExposure(input)]);
  if (!rows.length)
    return <p className={s.empty}>Для матрицы нужны продажи блюд. Выберите другой период или точку.</p>;
  const { period, dateFrom, dateTo, location, foodCostBasis } = input.filters;
  const query = new URLSearchParams({ period });
  if (dateFrom && dateTo) {
    query.set("from", dateFrom);
    query.set("to", dateTo);
  }
  if (location) query.set("location", location);
  if (foodCostBasis === "current") query.set("cost", "current");
  return (
    <MenuMatrix
      key={query.toString()}
      rows={rows}
      bucket={bucket}
      query={query.toString()}
      current={foodCostBasis === "current"}
      ingredients={exposure.choices.map((r) => ({
        id: r.id,
        name: r.name,
        unit: r.unit,
        price: r.price,
        dishes: r.dishes.map((d) => ({ id: d.id, units: d.units, sold: d.sold }))
      }))}
    />
  );
}
