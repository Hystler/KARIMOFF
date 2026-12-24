import { formatNumber } from "@/lib/format";
import {
  display as displayMetric,
  priced,
  type Reference,
  type ReadDataset,
  type Result
} from "./assistant-calculations";
import type { Window } from "./assistant-periods";
import { readMeasure, type Catalog } from "./assistant-plan";

export type ExpressionStep = {
  tokens: string[];
  selection: "all" | "highest" | "lowest" | "named" | "focus";
  limit: number;
  entity: string;
  focusKey?: string;
  parameters?: Reference["parameters"];
};

type Metric = NonNullable<ReturnType<typeof readMeasure>>;
type Data = Awaited<ReturnType<ReadDataset>>;
type Unit = Metric["column"]["unit"] | "ratio" | "points";
type Term = { unit: Unit; formula: string; evaluate: (values: number[]) => number };

function combine(op: string, left: Term, right: Term): Term | null {
  const a = left.unit;
  const b = right.unit;
  const binary = (unit: Unit, sign: string, fn: (x: number, y: number) => number, factor = ""): Term => ({
    unit,
    formula: `(${left.formula} ${sign} ${right.formula}${factor})`,
    evaluate: (values) => {
      const x = left.evaluate(values);
      const y = right.evaluate(values);
      return Number.isFinite(x) && Number.isFinite(y) ? fn(x, y) : NaN;
    }
  });
  if (op === "add" && a === b) return binary(a, "+", (x, y) => x + y);
  if (op === "subtract" && a === b) return binary(a === "percent" ? "points" : a, "−", (x, y) => x - y);
  if (op === "share" && a === b)
    return binary("percent", "/", (x, y) => (y > 0 ? (x / y) * 100 : NaN), " × 100");
  if (op === "divide" && (b === "count" || a === b))
    return binary(a === b ? "ratio" : a, "/", (x, y) => (y > 0 ? x / y : NaN));
  if (op === "multiply") {
    if (a === "percent" || b === "percent")
      return binary(a === "percent" ? b : a, "×", (x, y) => (x * y) / 100);
    if (a === "count" || b === "count") return binary(a === "count" ? b : a, "×", (x, y) => x * y);
  }
  return null;
}

function display(value: number, unit: Unit) {
  if (unit === "ratio") return formatNumber(value, 3) + " раза";
  if (unit === "points") return formatNumber(value, 2) + " п. п.";
  return displayMetric(value, unit);
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export async function calculateExpression(
  catalog: Catalog,
  read: ReadDataset,
  step: ExpressionStep,
  span: Window
): Promise<Result> {
  const { tokens, selection } = step;
  const links: Data["link"][] = [];
  const clarify = (body: string): Result => ({ answer: { title: "Нужно уточнение", body, links } });
  const invalid =
    "Уточните показатели и порядок действий в формуле. Используйте только показатели из отчётов.";
  if (!Array.isArray(tokens) || tokens.length < 3 || tokens.length > 11) return clarify(invalid);
  const fields: Metric[] = [];
  if (tokens.some((t) => typeof t !== "string")) return clarify(invalid);
  const metrics = tokens.map((t) => readMeasure(catalog, t));
  // Include the section only where labels would otherwise collide, e.g. channel vs network revenue.
  function labelFor(metric: Metric) {
    const ambiguous = metrics.some(
      (other) => other && other.table !== metric.table && other.column.label === metric.column.label
    );
    return (ambiguous ? metric.spec.label + " · " : "") + metric.column.label;
  }
  const stack: Term[] = [];
  for (const [i, token] of tokens.entries()) {
    const parameter = step.parameters?.[token];
    if (parameter && /^VALUE_[A-L]$/.test(token)) {
      const unit = parameter.kind === "percent" ? "percent" : "rub";
      stack.push({ unit, formula: display(parameter.value, unit), evaluate: () => parameter.value });
      continue;
    }
    const metric = metrics[i];
    if (metric) {
      const index = fields.push(metric) - 1;
      stack.push({
        unit: metric.column.unit,
        formula: labelFor(metric),
        evaluate: (values) => values[index]
      });
      continue;
    }
    const right = stack.pop();
    const left = stack.pop();
    if (!left || !right) return clarify(invalid);
    const term = combine(token, left, right);
    if (!term) return clarify("Проверьте действие и единицы измерения показателей.");
    stack.push(term);
  }
  if (stack.length !== 1 || !fields.length) return clarify(invalid);
  const [term] = stack;
  const formula = term.formula.slice(1, -1);
  if (fields.some((f) => f.spec.period !== fields[0].spec.period))
    return clarify(
      "Текущие остатки нельзя совместить с данными за период. Выберите показатели за один период."
    );

  const sources = new Map<string, Data>();
  let group: string | undefined;
  for (const { table } of fields) {
    if (sources.has(table)) continue;
    const data = await read(table, span);
    sources.set(table, data);
    if (!links.some((link) => link.href === data.link.href)) links.push(data.link);
    if (!data.rows.length) return clarify(data.note || "За выбранный период нет записей для расчёта.");
    if (data.rows.length === 1 && data.rows[0].key === "all") continue;
    if (group) return clarify("Выберите одну разбивку для расчёта. К ней можно добавить итоги по сети.");
    group = table;
  }
  const primary = fields.find((f) => f.table === group) ?? fields[0];
  const data = sources.get(primary.table)!;
  let rows = data.rows.filter(
    (row) => !["menu", "categories"].includes(primary.table) || (row.values.sold ?? 0) > 0
  );
  if (selection === "focus") rows = rows.filter((r) => step.focusKey && r.key === step.focusKey);
  if (selection === "named") {
    const name = normalize(step.entity);
    if (!name) return clarify("Уточните название позиции.");
    const exact = rows.filter((r) => normalize(r.name) === name);
    rows =
      exact.length || name.length < 3
        ? exact
        : rows.filter((r) => (" " + normalize(r.name) + " ").includes(" " + name + " "));
  }
  if ((selection === "focus" || selection === "named") && rows.length > 1)
    return clarify(
      "Подходит несколько позиций. Уточните полное название — " +
        rows
          .slice(0, 5)
          .map((r) => r.name)
          .join(", ") +
        "."
    );
  if (!rows.length) return clarify("Уточните название позиции или выберите другой период.");

  const operands = fields.map((metric) => {
    const { table, field, column } = metric;
    const source = sources.get(table)!;
    const label = labelFor(metric);
    return { field, column, label, source, scalar: table === group ? undefined : source.rows[0] };
  });
  const results = rows.flatMap((row) => {
    const values = operands.map(({ field, scalar }) => (scalar ?? row).values[field] ?? NaN);
    const value = term.evaluate(values);
    if (!Number.isFinite(value)) return [];
    const estimated = operands.some(({ scalar, field }) => priced.has(field) && (scalar ?? row).estimated);
    return [{ row, values, value, estimated }];
  });
  if (!results.length)
    return clarify(
      data.period + ". Недостаточно данных. Проверьте наличие значений и положительное основание деления."
    );
  const ranking = selection === "highest" || selection === "lowest";
  if (ranking) results.sort((a, b) => (selection === "lowest" ? a.value - b.value : b.value - a.value));
  const limit = ranking && Number.isInteger(step.limit) ? Math.max(1, Math.min(10, step.limit)) : 10;
  const selected = results.slice(0, limit);
  const single = selected.length === 1;
  const first = selected[0];
  const output = (item: typeof first) => (item.estimated ? "≈ " : "") + display(item.value, term.unit);
  const inputs = (item: typeof first) =>
    operands.map(({ label, column, scalar, field }, i) => ({
      label,
      value:
        (priced.has(field) && (scalar ?? item.row).estimated ? "≈ " : "") +
        display(item.values[i], column.unit)
    }));
  const notes = new Set<string>();
  if (step.parameters && Object.keys(step.parameters).length)
    notes.add("Сценарий по условиям вопроса. Остальные показатели считаются неизменными.");
  for (const { source, field } of operands) {
    if (source.note) notes.add(source.note);
    if (source.notes?.[field]) notes.add(source.notes[field]);
  }
  if (selected.some((item) => item.estimated)) notes.add("Часть исходных данных оценочная.");
  if (results.length < rows.length) notes.add(`С данными — ${results.length} из ${rows.length}.`);
  if (selected.length < results.length) notes.add(`Показано ${selected.length} из ${results.length}.`);
  return {
    answer: {
      title: single ? (group ? first.row.name + " · " : "") + formula + " — " + output(first) : formula,
      body: data.period,
      links,
      note: [...notes].join(" "),
      rows: single
        ? inputs(first)
        : selected.map((item) => ({
            label: item.row.name,
            value:
              output(item) +
              " · " +
              inputs(item)
                .map((input) => input.value)
                .join(", ")
          }))
    },
    reference: {
      metric: primary.table + "." + primary.field,
      tokens,
      parameters: step.parameters,
      selection,
      key: single ? first.row.key : null,
      span,
      limit: ranking ? limit : undefined
    }
  };
}
