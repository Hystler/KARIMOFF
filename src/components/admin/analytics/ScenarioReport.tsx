import { loadExposure } from "@/lib/analytics/exposure";
import { financialInputs } from "@/lib/analytics/trade";
import { loadPurchaseScenario } from "@/lib/analytics/scenario-storage";
import { loadScenarioDemandHistory } from "@/lib/analytics/scenario-history";
import type { ReportContext } from "@/lib/analytics/workspace";
import { ScenarioLab } from "./ScenarioLab";
import s from "./Reports.module.css";

export async function ScenarioReport(input: ReportContext) {
  const [data, raw, scenario, history] = await Promise.all([
    financialInputs({ ...input, filters: { ...input.filters, foodCostBasis: "current" } }),
    loadExposure(input),
    loadPurchaseScenario(input.scope, input.filters.location),
    loadScenarioDemandHistory(input).catch(() => null)
  ]);
  if (!data.totals.sales && !scenario.changes.length)
    return (
      <p className={s.empty}>Для моделирования нужны продажи. Выберите период с завершёнными заказами.</p>
    );
  const ingredient = typeof input.raw.ingredient === "string" ? input.raw.ingredient : "";
  const price = Number(input.raw.price);
  const mode = input.raw.mode === "business" ? "business" : "raw";
  return (
    <ScenarioLab
      key={JSON.stringify([scenario.identityKey, input.scope.cacheKey, input.filters, ingredient, mode, price])}
      data={data}
      exposure={raw}
      initialId={ingredient}
      mode={mode}
      scenario={scenario}
      location={input.filters.location}
      history={history}
      initialPrice={Number.isFinite(price) && price >= -30 && price <= 60 ? price : 0}
    />
  );
}
