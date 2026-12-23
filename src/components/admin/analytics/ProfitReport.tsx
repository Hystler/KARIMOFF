import { financialInputs } from "@/lib/analytics/trade";
import type { ReportContext } from "@/lib/analytics/workspace";
import { ProfitSheet } from "./ProfitSheet";
import s from "./Reports.module.css";

export async function ProfitReport(context: ReportContext) {
  const data = await financialInputs(context);
  if (!data.channels.length)
    return (
      <p className={s.empty}>
        За этот период нет продаж и возвратов. Попробуйте выбрать другой период или точку.
      </p>
    );
  return (
    <ProfitSheet
      key={JSON.stringify([context.filters, data.expenses])}
      data={data}
      current={context.filters.foodCostBasis === "current"}
    />
  );
}
