import type { AssistantAnswer } from "./advisor";
import type { DatasetRows, DatasetSpec } from "./assistant-dataset";
import { readMeasure, type Catalog, type MeasureStep } from "./assistant-plan";
import { previousWindow, type Window } from "./assistant-periods";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";

type Row = DatasetRows["rows"][number];
type Unit = DatasetSpec["measures"][string]["unit"];
export type ReadDataset = (
  table: string,
  span: Window
) => Promise<DatasetRows & { link: { label: string; href: string }; period: string }>;
export type Reference = {
  metric: string;
  key: string | null;
  selection: MeasureStep["selection"];
  span: Window;
  menuReport?: "menu" | "total" | "rate" | "unit";
  limit?: number;
  operation?: "share" | "divide" | "subtract";
  base?: string;
  tokens?: string[];
  parameters?: Record<string, { value: number; kind: "money" | "percent" }>;
  condition?: { field: string; op: "gt" | "lt" | "lte" | "gte" | "eq"; value: number };
};
export type Result = {
  answer: AssistantAnswer;
  reference?: Reference;
  menuValue?: { group: string; label: string; value: string; notes: string[] };
};
type Metric = NonNullable<ReturnType<typeof readMeasure>>;

const explanation = (text: string, links?: AssistantAnswer["links"]): Result => ({
  answer: { title: "Нужно уточнение", body: text, links }
});
const norm = (s: string) =>
  s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^а-яa-z0-9]+/gu, " ")
    .trim();
export const priced = new Set([
  "profit",
  "unitProfit",
  "unitCost",
  "cost",
  "profitPerOrder",
  "costPerDay",
  "profitPerDay",
  "profitShare",
  "foodCost",
  "margin",
  "operating",
  "operatingMargin",
  "profitWithDelivery",
  "breakEven"
]);
export function display(n: number, unit: Unit) {
  if (!Number.isFinite(n)) return "—";
  if (unit === "percent") return formatPercent(n, 2);
  if (unit === "rub") return formatRub(n, 2);
  return (
    formatNumber(n, 2) + { minutes: " мин", count: "", number: "", kg: " кг", liter: " л", pcs: " шт." }[unit]
  );
}

function choose(
  rows: Row[],
  metric: Metric,
  step: MeasureStep,
  focus: Reference | undefined,
  question: string
) {
  if (step.selection === "focus") {
    if (!focus?.key || !focus.metric.startsWith(metric.table + ".")) return [];
    return rows.filter((row) => row.key === focus.key);
  }
  if (step.selection === "named") {
    const target = norm(step.entity);
    if (!target || !(" " + norm(question) + " ").includes(" " + target + " ")) return [];
    const exact = rows.filter((row) => norm(row.name) === target);
    if (exact.length) return exact;
    const partial =
      target.length >= 3
        ? rows.filter((row) => (" " + norm(row.name) + " ").includes(" " + target + " "))
        : [];
    return partial;
  }
  return rows;
}

function arithmetic(left: Metric, right: Metric, op: MeasureStep["operation"], a: number, b: number) {
  const unit = left.column.unit;
  if (op === "subtract" && unit === right.column.unit) {
    const difference = a - b;
    return {
      number: difference,
      formatted: unit === "percent" ? formatNumber(difference, 2) + " п. п." : display(difference, unit)
    };
  }
  if (b <= 0) return null;
  if (op === "share" && right.column.unit === unit && unit !== "percent")
    return { number: (a / b) * 100, formatted: formatPercent((a / b) * 100, 2) };
  if (op === "divide" && right.column.unit === "count")
    return { number: a / b, formatted: display(a / b, unit) };
  if (op === "divide" && right.column.unit === unit)
    return { number: a / b, formatted: formatNumber(a / b, 3) + " раза" };
  return null;
}

export async function calculateMeasure(
  catalog: Catalog,
  read: ReadDataset,
  step: MeasureStep,
  question: string,
  span: Window,
  focus?: Reference,
  limit = 1,
  comparison?: Window
): Promise<Result> {
  const metric = readMeasure(catalog, step.metric);
  if (!metric)
    return explanation(
      "Для этой части вопроса нет проверяемых данных. Можно спросить о продажах, затратах, бронированиях, гостях, складе или меню."
    );
  const { table, field, column, spec } = metric;
  if (
    step.operation === "compare" &&
    focus?.metric === step.metric &&
    focus.operation &&
    focus.base &&
    ["focus", "all"].includes(step.selection)
  ) {
    const paired = { ...step, operation: focus.operation, base: focus.base };
    const current = await calculateMeasure(catalog, read, paired, question, span, focus, limit);
    const before = await calculateMeasure(
      catalog,
      read,
      paired,
      question,
      comparison ?? previousWindow(span),
      focus,
      limit
    );
    return {
      answer: { title: "Сравнение периодов", body: "", parts: [current.answer, before.answer] },
      reference: current.reference
    };
  }
  const data = await read(table, span);
  const links = [data.link];
  const rows = data.rows.filter(
    (row) => !["menu", "categories"].includes(table) || (row.values.sold ?? 0) > 0
  );
  if (!rows.length)
    return explanation(data.note || "Нет записей в разделе «" + spec.label + "» за выбранный период.", links);
  const candidates = choose(rows, metric, step, focus, question);
  if (!candidates.length)
    return explanation(
      "Не нашёл выбранную позицию в этом разделе за указанный период. Уточните её название.",
      links
    );
  if (candidates.length > 1 && step.selection === "named")
    return explanation(
      "Подходит несколько вариантов. Уточните название — " +
        candidates
          .slice(0, 5)
          .map((row) => row.name)
          .join(", ") +
        ".",
      links
    );
  const derived = step.operation !== "value" && step.operation !== "compare";
  const second = derived ? readMeasure(catalog, step.base) : null;
  if (derived && (!second || second.spec.period !== spec.period))
    return explanation("Не удалось совместить показатели за одинаковый период.", links);
  const baseData = second ? await read(second.table, span) : null;
  const computed = new Map<
    Row,
    { number: number; formatted: string; amount: number; approximate: boolean }
  >();
  // Rank the result of the expression (e.g. refund rate), not just its numerator.
  if (second && baseData) {
    if (!links.some((l) => l.href === baseData.link.href)) links.push(baseData.link);
    const bases = new Map(baseData.rows.map((row) => [row.key, row]));
    for (const row of candidates) {
      const denominator = table === second.table ? bases.get(row.key) : bases.get("all");
      const a = row.values[field],
        b = denominator?.values[second.field];
      if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
      const result = arithmetic(metric, second, step.operation, a, b);
      if (result && Number.isFinite(result.number))
        computed.set(row, {
          ...result,
          amount: b,
          approximate: priced.has(second.field) && !!denominator?.estimated
        });
    }
    if (!computed.size)
      return explanation(
        "Нет сопоставимых данных для расчёта. Проверьте единицы и основание. Делить можно только на положительное значение.",
        links
      );
  }
  const score = (row: Row) => (derived ? computed.get(row)?.number : row.values[field]);
  const ordered = candidates
    .filter((row) => Number.isFinite(score(row)))
    .sort((a, b) => (step.selection === "lowest" ? 1 : -1) * (score(a)! - score(b)!));
  if (!ordered.length)
    return explanation(
      `${column.label} · ${data.period}. Для расчёта недостаточно данных. ${data.notes?.[field] ?? data.note ?? ""}`.trim(),
      links
    );
  const take = step.selection === "all" ? Math.min(10, ordered.length) : limit;
  const selected = ordered.slice(0, take);
  const first = selected[0];
  const isTie = ordered.length > 1 && score(ordered[1]) === score(first);
  if (isTie && take === 1) selected.push(...ordered.slice(1, 5).filter((r) => score(r) === score(first)));
  const single = selected.length === 1;
  const ref: Reference = {
    metric: step.metric,
    selection: step.selection,
    key: single ? first.key : null,
    limit: limit > 1 && ["highest", "lowest"].includes(step.selection) ? limit : undefined,
    span
  };
  const isEstimate = priced.has(field) && selected.some((r) => r.estimated);
  const value = (r: Row) =>
    (priced.has(field) && r.estimated ? "≈ " : "") + display(r.values[field]!, column.unit);
  const name = first.key === "all" ? column.label : first.name + " · " + column.label.toLocaleLowerCase("ru");
  const period = data.period;
  const notes = [column.formula];
  if (data.note) notes.push(data.note);
  if (data.notes?.[field]) notes.push(data.notes[field]);
  if (isEstimate) notes.push("Часть себестоимости оценочная.");
  if (candidates.length !== ordered.length)
    notes.push(`С данными — ${ordered.length} из ${candidates.length}.`);
  if (selected.length < ordered.length && !single)
    notes.push(`Показано ${selected.length} из ${ordered.length}.`);
  let title = single
    ? name + " — " + value(first)
    : spec.label + " · " + column.label.toLocaleLowerCase("ru");
  const details: NonNullable<AssistantAnswer["rows"]> = [];
  if (step.operation === "compare") {
    if (spec.period === "current")
      return explanation(
        "В этом разделе есть только текущий остаток. Историческое сравнение недоступно.",
        links
      );
    const before = await read(table, comparison ?? previousWindow(span));
    if (before.link.href === data.link.href) return explanation("Выберите два разных периода.", links);
    links.push(before.link);
    if (before.note) notes.push(before.note);
    if (before.notes?.[field]) notes.push(before.notes[field]);
    for (const row of selected) {
      const other = before.rows.find((r) => r.key === row.key);
      const base = other?.values[field];
      const amount = row.values[field]!;
      if (!other || base == null || !Number.isFinite(base)) {
        details.push({ label: single ? before.period : row.name, value: "Нет базы сравнения" });
        continue;
      }
      const diff = amount - base;
      const change =
        (diff > 0 ? "+" : "") +
        (column.unit === "percent" ? formatNumber(diff, 2) + " п. п." : display(diff, column.unit));
      const relative =
        base > 0 && column.unit !== "percent"
          ? " (" + (diff > 0 ? "+" : "") + formatPercent((100 * diff) / base, 2) + ")"
          : "";
      if (single)
        details.push(
          { label: before.period, value: value(other) },
          { label: "Изменение", value: change + relative }
        );
      else
        details.push({
          label: row.name,
          value: value(other) + " → " + value(row) + " · " + change + relative
        });
      if (
        priced.has(field) &&
        other.estimated &&
        !isEstimate &&
        !notes.includes("Часть себестоимости оценочная.")
      )
        notes.push("Часть себестоимости оценочная.");
    }
    if (!single) notes.push("Слева — " + before.period + ", справа — " + period + ".");
  } else if (step.operation !== "value" && second && baseData) {
    ref.operation = step.operation;
    ref.base = step.base;
    const sign = step.operation === "subtract" ? " − " : " / ";
    const formula =
      column.label +
      sign +
      second.column.label.toLocaleLowerCase("ru") +
      (step.operation === "share" ? " × 100" : "");
    title = formula;
    notes.push(second.column.formula);
    if (baseData.note) notes.push(baseData.note);
    if (baseData.notes?.[second.field]) notes.push(baseData.notes[second.field]);
    for (const row of selected) {
      const { amount: b, formatted, approximate } = computed.get(row)!;
      const output = ((priced.has(field) && row.estimated) || approximate ? "≈ " : "") + formatted;
      if (single) {
        title = (row.key === "all" ? "" : row.name + " · ") + formula + " — " + output;
        details.push(
          { label: column.label, value: value(row) },
          { label: second.column.label, value: (approximate ? "≈ " : "") + display(b, second.column.unit) }
        );
      } else
        details.push({
          label: row.name,
          value: value(row) + sign + display(b, second.column.unit) + " → " + output
        });
    }
  } else if (!single) {
    for (const row of selected) details.push({ label: row.name, value: value(row) });
  } else if (
    (table === "menu" || table === "categories") &&
    ["profit", "margin", "unitProfit", "cost", "foodCost"].includes(field)
  ) {
    const fields = ["cost", "foodCost"].includes(field)
      ? ["cost", "revenue", "foodCost", "sold"]
      : ["revenue", "cost", "sold", "margin", "profit"];
    for (const id of fields) {
      if (id !== field && first.values[id] != null && spec.measures[id])
        details.push({
          label: spec.measures[id].label,
          value:
            (priced.has(id) && first.estimated ? "≈ " : "") +
            display(first.values[id]!, spec.measures[id].unit)
        });
    }
    if (field === "margin" && step.selection === "focus") {
      const leader = rows
        .filter((row) => Number.isFinite(row.values.margin))
        .sort((a, b) => b.values.margin! - a.values.margin!)[0];
      if (leader && leader.key !== first.key)
        details.push({ label: "Лидер по проценту · " + leader.name, value: value(leader) });
    }
  }
  return {
    answer: { title, body: period, rows: details, note: [...new Set(notes)].join(" "), links },
    reference: ref,
    menuValue:
      single && table === "menu" && step.operation === "value"
        ? {
            group: JSON.stringify([first.key, span.from, span.to]),
            label: column.label,
            value: value(first),
            notes
          }
        : undefined
  };
}
