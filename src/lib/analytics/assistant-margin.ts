import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import type { AssistantAnswer, AssistantRequest } from "./advisor";
import type { MenuRow } from "./menu-math";

type Metric = Extract<AssistantRequest, { kind: "margin" }>["metric"];
const titles: Record<Metric, string> = {
  total: "Валовая прибыль за период",
  unit: "Прибыль с порции",
  rate: "Маржа в процентах"
};

function measure(row: MenuRow, metric: Metric) {
  if (metric === "unit") return row.unitProfit;
  if (metric === "total") return row.profit;
  return row.profit !== null && Number.isFinite(row.revenue) && row.revenue > 0
    ? (100 * row.profit) / row.revenue
    : null;
}

function leaders(rows: MenuRow[], metric: Metric) {
  let best = -Infinity;
  const winners: MenuRow[] = [];
  let count = 0;
  for (const row of rows) {
    const value = measure(row, metric);
    if (value === null || !Number.isFinite(value)) continue;
    count++;
    if (value > best) {
      best = value;
      winners.length = 0;
    }
    if (value === best) winners.push(row);
  }
  const amount = !count ? "Нет данных" : metric === "rate" ? formatPercent(best, 2) : formatRub(best, 2);
  const names = winners
    .slice(0, 3)
    .map((row) => "«" + row.name + "»")
    .join(", ");
  const more = winners.length > 3 ? " и ещё " + (winners.length - 3) : "";
  return {
    metric,
    winners,
    count,
    names: names + more,
    amount,
    estimated: winners.some((row) => row.estimated)
  };
}

export function marginAnswer(rows: MenuRow[], focus: Metric, period: string): AssistantAnswer {
  const sold = rows.filter((row) => row.sold > 0);
  const metrics: Metric[] = ["total", "unit", "rate"];
  const results = [focus, ...metrics.filter((metric) => metric !== focus)].map((metric) =>
    leaders(sold, metric)
  );
  const [first] = results;
  const top = first.winners[0];
  if (!top)
    return {
      title: "Недостаточно данных для сравнения",
      body:
        period +
        ". Проверьте продажи и себестоимость блюд. Для маржи в процентах нужна положительная выручка."
    };
  const details =
    first.winners.length > 1
      ? "Несколько позиций с одинаковым результатом."
      : `Продано порций — ${formatNumber(top.sold, 2)}. Выручка — ${formatRub(top.revenue, 2)}.`;
  const coverage =
    first.count < sold.length ? ` Сопоставимых позиций — ${first.count} из ${sold.length}.` : "";
  return {
    focusKey: first.winners.length === 1 ? top.key : undefined,
    title: `${first.names} — ${first.estimated ? "≈ " : ""}${first.amount}`,
    body: `${titles[focus]} · ${period} · все точки. ${details}${coverage}`,
    rows: results.map(({ metric, names, estimated, amount }) => ({
      label: [titles[metric], names].filter(Boolean).join(" · "),
      value: (estimated ? "≈ " : "") + amount
    })),
    note: [
      results.some((r) => r.estimated) ? "Знак ≈ отмечает расчёты с оценочной себестоимостью." : "",
      "Валовая прибыль учитывает скидки и возвраты. Маржа — доля валовой прибыли в выручке. Прибыль с порции рассчитана по продажам до возвратов.",
      results.some((r) => r.count < sold.length)
        ? "Позиции без данных для конкретного показателя пропущены."
        : ""
    ]
      .filter(Boolean)
      .join(" ")
  };
}
