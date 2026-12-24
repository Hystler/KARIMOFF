import "server-only";
import {
  purchaseHorizon,
  type AssistantRequest,
  type IngredientOption,
  type IngredientScenario
} from "./advisor";
import {
  calculateMeasure,
  display,
  type ReadDataset,
  type Reference,
  type Result
} from "./assistant-calculations";
import type { PendingIngredient } from "./assistant-context";
import { clarify, resolveIngredient } from "./assistant-choice";
import { calculateExpression } from "./assistant-expression";
import { previousWindow, trailing, type Window } from "./assistant-periods";
import { readMeasure, simpleStep, type Catalog, type PlanStep } from "./assistant-plan";
import type { BoundValues } from "./assistant-values";

export type DialogResult = Result & { scenario?: IngredientScenario; pending?: PendingIngredient };
type Execution = {
  catalog: Catalog;
  read: ReadDataset;
  previous: Reference[];
  scenario?: IngredientScenario;
  classic: (request: AssistantRequest, span?: Window) => Promise<DialogResult>;
  ingredients: () => Promise<IngredientOption[]>;
  today: string;
  bound: BoundValues;
  question: string;
  limit: number;
};
type Simulation = Extract<PlanStep, { scenario: string }>;
type Condition = NonNullable<Reference["condition"]>;
const help = (body: string): DialogResult => ({ answer: { title: "Нужно уточнение", body } });
const unavailable = {
  missing_data: "Для этой части вопроса в доступных отчётах нет нужных данных или разбивки.",
  ambiguous: "Уточните показатель, объект или условие расчёта.",
  period: "Уточните период. Для текущих остатков нет исторического среза.",
  unsupported_action: "Помощник может читать отчёты и моделировать изменения. Изменение записей недоступно."
};

// A name must be a local placeholder or a verbatim phrase from this turn.
function literal(name: string, bound: BoundValues) {
  if (Object.hasOwn(bound.names, name)) return bound.names[name];
  const norm = (s: string) =>
    " " +
    s
      .toLowerCase()
      .replaceAll("ё", "е")
      .replace(/[^\p{L}\p{N}_]+/gu, " ")
      .trim() +
    " ";
  if (!name.trim() || /(?:NAME|VALUE|PERIOD)_/i.test(name) || !norm(bound.text).includes(norm(name)))
    return null;
  return name;
}

async function simulate(step: Simulation, env: Execution, last?: IngredientScenario): Promise<DialogResult> {
  const { bound, classic, question, today } = env;
  const input = bound.values[step.parameter];
  if (step.scenario === "probability") {
    if (step.parameter === "weekAgo") return classic({ kind: "probability", threshold: null });
    if (
      !input ||
      input.kind === "percent" ||
      input.value <= 0 ||
      input.value > 1e9 ||
      Number(input.value.toFixed(2)) !== input.value
    )
      return help("Укажите порог выручки в рублях для завтрашнего дня.");
    return classic({ kind: "probability", threshold: input.value });
  }
  const price = step.scenario === "price";
  const { entity, terms } = step;
  async function forIngredient(
    task: Exclude<PendingIngredient["task"], { kind: "inventory" }>
  ): Promise<DialogResult> {
    if (entity === "previous") {
      if (!last) return clarify(task, []);
      return classic({ ...task, ingredient: last.ingredient });
    }
    const name = literal(entity, bound);
    if (!name) return clarify(task, []);
    const resolved = resolveIngredient(
      task,
      name,
      await env.ingredients(),
      terms,
      Object.hasOwn(bound.names, entity)
    );
    if ("pending" in resolved) return resolved;
    return classic({ ...task, ingredient: resolved.id });
  }
  if (step.scenario === "purchase") {
    const horizon =
      step.parameter === "calendar"
        ? purchaseHorizon(question.toLowerCase(), today)
        : input?.kind === "number"
          ? input.value
          : null;
    if (!horizon || !Number.isInteger(horizon) || horizon < 1 || horizon > 7)
      return help("Назовите ингредиент и срок закупки от одного до семи дней.");
    return forIngredient({ kind: "stock", horizon });
  }
  const reuse = step.parameter === "previous" && !price;
  if (reuse && Object.values(bound.values).some((v) => v.kind === "percent"))
    return help("Уточните, какой процент использовать для ингредиента.");
  const amount = reuse ? last?.percent : input?.kind === "percent" ? input.value : undefined;
  if (!amount) return help("Укажите ненулевое изменение цены в процентах.");
  const down =
    step.direction === "down" ||
    (step.direction === "same" &&
      (reuse || input.explicitSign ? amount < 0 : !price && !!last && last.percent < 0));
  const percent = (down ? -1 : 1) * Math.abs(amount);
  if (!reuse && input.explicitSign && amount !== percent)
    return help("Знак и направление изменения расходятся. Уточните, растёт цена или снижается.");
  if (price) {
    if (step.entity || !Number.isInteger(percent) || percent < -30 || percent > 60)
      return help("Для цен всего меню задайте целое изменение от −30% до +60%.");
    return classic({ kind: "price", percent });
  }
  if (percent < -90 || percent > 500) return help("Нужны ингредиент и изменение его цены от −90% до +500%.");
  return forIngredient({
    kind: "ingredient",
    percent,
    ...(step.scenario === "loss" ? { mode: "loss" as const } : {})
  });
}

function filteredReader(env: Execution, condition: Condition, ids: string[]): ReadDataset | null {
  const m = readMeasure(env.catalog, condition.field);
  if (!m || !ids.some((id) => id.startsWith(m.table + "."))) return null;
  const { op, value } = condition;
  const sign = { gt: ">", lt: "<", gte: "≥", lte: "≤", eq: "=" }[op];
  return async (table, span) => {
    const data = await env.read(table, span);
    if (table !== m.table) return data;
    const rows = data.rows.filter((row) => {
      const n = row.values[m.field];
      if (n == null || !Number.isFinite(n)) return false;
      return { gt: n > value, lt: n < value, gte: n >= value, lte: n <= value, eq: n === value }[op];
    });
    const label = m.column.label + " " + sign + " " + display(value, m.column.unit);
    const note =
      label +
      ". " +
      (rows.length
        ? "Подходит строк — " + rows.length + "."
        : "Нет строк с подтверждённым значением по этому условию.");
    return { ...data, rows, note: [note, data.note].filter(Boolean).join(" ") };
  };
}

async function executeStep(
  step: PlanStep,
  env: Execution,
  refs: Reference[],
  last?: IngredientScenario
): Promise<DialogResult> {
  const { bound, catalog, classic, today } = env;
  if ("unavailable" in step) return help(unavailable[step.unavailable]);
  if ("scenario" in step) return simulate(step, env, last);
  const prior = refs[0];
  const slot = step.period === "default" ? 0 : step.period.charCodeAt(0) - 65;
  const requested = bound.windows[slot];
  const comparison = bound.windows.length === 2 ? bound.windows[1 - slot] : undefined;
  const defaultSpan = prior?.span ?? trailing(today, 28);
  if ("report" in step) {
    if (step.report === "menu") return classic({ kind: "menu" }, requested ?? defaultSpan);
    if (
      step.period !== "default" &&
      !(step.report === "hall" && requested?.from === today && requested.to === today)
    )
      return help(
        "Для этого анализа предусмотрен свой период. Уточните, какой показатель нужен за выбранные даты."
      );
    return classic({ kind: step.report });
  }
  const repeat = "repeat" in step;
  if (repeat && !prior) return help("Сначала укажите показатель или расчёт, который нужно повторить.");
  if (repeat && step.repeat === "value" && prior.menuReport) {
    return classic(
      prior.menuReport === "menu" ? { kind: "menu" } : { kind: "margin", metric: prior.menuReport, days: 28 },
      requested ?? prior.span
    );
  }
  let selection = repeat ? (prior.selection === "named" ? "focus" : prior.selection) : step.selection;
  const entity = !repeat && selection === "named" ? literal(step.entity, bound) : "";
  if (entity === null) return help("Уточните название из справочника или возьмите его в кавычки.");
  const tokens = repeat ? prior.tokens : "tokens" in step ? step.tokens : undefined;
  const id = repeat ? prior.metric : "metric" in step ? step.metric : undefined;
  const ids = tokens ?? (id ? [id] : []);
  let focus = repeat
    ? prior
    : refs.find((r) => ids.some((key) => key.startsWith(r.metric.split(".")[0] + ".")));
  const span = requested ?? (selection === "focus" ? focus?.span : undefined) ?? defaultSpan;
  const current = ids.some((key) => readMeasure(catalog, key)?.spec.period === "current");
  if (current && requested && (requested.from !== today || requested.to !== today))
    return help(unavailable.period);
  if (!current && !requested && /(?<![а-яё])завтра(?![а-яё])/i.test(bound.text))
    return help("Продажи за завтра ещё неизвестны. Можно оценить вероятность превышения порога выручки.");
  if (
    !repeat &&
    selection === "named" &&
    id?.startsWith("inventory.") &&
    "metric" in step &&
    step.operation === "value" &&
    !("where" in step)
  ) {
    const choice = resolveIngredient(
      { kind: "inventory", metric: id },
      entity,
      await env.ingredients(),
      step.terms,
      Object.hasOwn(bound.names, step.entity)
    );
    if ("pending" in choice) return choice;
    selection = "focus";
    focus = { metric: id, selection, key: choice.id, span };
  }
  let condition = repeat ? prior.condition : undefined;
  if ("where" in step) {
    const { field, op, value } = step.where;
    const input = bound.values[value];
    const unit = readMeasure(catalog, field)?.column.unit;
    if (
      !input ||
      !unit ||
      (input.kind === "percent" && unit !== "percent") ||
      (input.kind === "money" && unit !== "rub")
    )
      return help("Проверьте единицы порога и показателя.");
    condition = { field, op, value: input.value };
  }
  const read = condition ? filteredReader(env, condition, ids) : env.read;
  if (!read) return help("Для отбора и расчёта выберите одну разбивку.");
  const limit = repeat ? (prior.limit ?? 1) : env.limit;
  let result: Result;
  if (tokens) {
    const parameters: NonNullable<Reference["parameters"]> = {};
    for (const token of tokens) {
      if (!token.startsWith("VALUE_")) continue;
      const param = repeat ? prior.parameters?.[token] : bound.values[token];
      if (!param || param.kind === "number")
        return help("Для расчёта укажите сумму в рублях или изменение в процентах.");
      parameters[token] = { value: param.value, kind: param.kind };
    }
    const run = (period: Window) =>
      calculateExpression(
        catalog,
        read,
        { tokens, entity, selection, limit, parameters, focusKey: focus?.key ?? undefined },
        period
      );
    result = await run(span);
    if (result.reference && repeat && step.repeat === "compare") {
      if (current) return help(unavailable.period);
      const before = await run(comparison ?? previousWindow(span));
      result.answer = { title: "Сравнение периодов", body: "", parts: [result.answer, before.answer] };
    }
  } else {
    if (!id) return help(unavailable.missing_data);
    const query = repeat
      ? simpleStep(id, {
          selection,
          operation: step.repeat === "compare" ? "compare" : (prior.operation ?? "value"),
          base: prior.base ?? "none"
        })
      : "metric" in step
        ? { ...step, entity, selection }
        : null;
    if (!query) return help(unavailable.missing_data);
    result = await calculateMeasure(catalog, read, query, env.question, span, focus, limit, comparison);
  }
  if (condition && result.reference) result.reference.condition = condition;
  return result;
}

export async function executePlan(steps: PlanStep[], env: Execution) {
  const refs = [...env.previous];
  const results: DialogResult[] = [];
  const seen = new Set<string>();
  let scenario = env.scenario;
  for (const step of steps) {
    const key = JSON.stringify(step);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const result = await executeStep(step, env, refs, scenario);
      if (result.reference) refs.unshift(result.reference);
      if (result.scenario) scenario = result.scenario;
      results.push(result);
    } catch {
      results.push(
        help("Не удалось загрузить данные для этой части вопроса. Попробуйте запросить её отдельно.")
      );
    }
  }
  return results;
}
