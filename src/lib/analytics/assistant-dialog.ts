import "server-only";
import {
  ingredientFollowUp,
  interpretQuestion,
  type IngredientScenario,
  type AssistantAnswer,
  type AssistantRequest
} from "./advisor";
import { answerOwner, assistantIngredients } from "./owner-briefing";
import { commerce, loadCommerce } from "./assistant-commerce";
import { operations, loadOperation } from "./assistant-operations";
import { calculateMeasure, type Reference, type Result, type ReadDataset } from "./assistant-calculations";
import {
  readContext,
  conversationalText,
  remember,
  contextTags,
  asksPercentage,
  followUp,
  suggestions
} from "./assistant-context";
import { extractWindows, trailing, type Window } from "./assistant-periods";
import { planMeasures, simpleStep, type Catalog, type MeasureStep } from "./assistant-plan";
import { withAssistantModel } from "./assistant-openai";
import { assistantModel } from "./assistant-router";
import { parseAnalyticsFilters } from "./filters";
import { getAnalyticsRange, getDateKey } from "./periods";
import type { AnalyticsScope } from "./types";

const catalog: Catalog = { ...commerce, ...operations };
export type DialogReply = { answer: AssistantAnswer; context: string | null };
export type DialogInput = ({ question: string; useAI: boolean } | { calculation: AssistantRequest }) & {
  context: string | null;
};

function reader(scope: AnalyticsScope): ReadDataset {
  const cache = new Map<string, ReturnType<ReadDataset>>();
  async function load(table: string, span: Window) {
    const params = { period: "custom" as const, from: span.from, to: span.to };
    const filters = parseAnalyticsFilters(params);
    const range = getAnalyticsRange({ period: "custom", dateFrom: span.from, dateTo: span.to });
    const input = { scope, filters, range };
    const source = catalog[table];
    const current = source.period === "current";
    const data = Object.hasOwn(commerce, table)
      ? await loadCommerce(table as keyof typeof commerce, input)
      : await loadOperation(table as keyof typeof operations, input);
    const period = current ? "На момент запроса" : range.label;
    const href = current ? source.path : source.path + "?" + new URLSearchParams(params);
    return { ...data, period, link: { href, label: source.label + " · " + period } };
  }
  return (table, span) => {
    const id = table + ":" + span.from + ":" + span.to;
    if (!cache.has(id)) {
      if (cache.size >= 12) throw new Error("analysis_budget");
      cache.set(id, load(table, span));
    }
    return cache.get(id)!;
  };
}

function limitFor(q: string) {
  const n = q.match(/(?:топ[- ]*|первые |лучшие )(\d+)/i)?.[1];
  if (n) return Math.min(10, Math.max(1, Number(n)));
  if (/(?:^| )три /i.test(q)) return 3;
  if (/(?:^| )пять /i.test(q)) return 5;
  return 1;
}

function message(body: string): Result {
  return { answer: { title: "Нужно уточнение", body } };
}
function reportUnavailable(): Result {
  return message("Не удалось загрузить один из отчётов. Повторите запрос по этому показателю.");
}

function localMeasure(text: string): MeasureStep | null {
  const term = text
    .toLowerCase()
    .replace(/period_[abc]|[?!.]/g, "")
    .replace(/^(какая|сколько|какой|покажи|какие|какова) /, "")
    .trim();
  const found = Object.entries(catalog).flatMap(([table, spec]) =>
    Object.entries(spec.measures)
      .filter(([, m]) => m.label.toLowerCase() === term)
      .map(([name]) => table + "." + name)
  );
  const result = found.find((x) => x.startsWith("finance.")) ?? (found.length === 1 ? found[0] : null);
  return result ? simpleStep(result) : null;
}

function summary(
  request: AssistantRequest,
  answer: AssistantAnswer,
  today: string,
  span?: Window
): Reference | undefined {
  if (request.kind === "menu" && answer.focusKey)
    return {
      metric: "menu.unitProfit",
      key: answer.focusKey,
      selection: "focus",
      menuReport: "menu",
      span: span ?? trailing(today, 28)
    };
  if (request.kind === "margin") {
    const field = { total: "profit", rate: "margin", unit: "unitProfit" }[request.metric];
    return {
      metric: "menu." + field,
      key: answer.focusKey ?? null,
      selection: "highest",
      menuReport: request.metric,
      span: span ?? trailing(today, request.days)
    };
  }
  if (request.kind === "yesterday")
    return { metric: "finance.revenue", key: "all", selection: "all", span: trailing(today, 1) };
}

// Within one turn, keep one breakdown per dish and period. Retain independent
// rankings, comparisons and the full set of references for later questions.
function answerBlocks(results: Result[]) {
  const blocks: AssistantAnswer[] = [];
  type Breakdown = AssistantAnswer & { rows: NonNullable<AssistantAnswer["rows"]> };
  const groups = new Map<string, { answer: Breakdown; primary: string; notes: Set<string> }>();
  for (const { answer, menuValue, reference } of results) {
    if (!menuValue) {
      blocks.push(answer);
      continue;
    }
    const { group, label, value, notes } = menuValue;
    const existing = groups.get(group);
    if (!existing || reference?.selection !== "focus") {
      const block = { ...answer, rows: [...(answer.rows ?? [])] };
      blocks.push(block);
      groups.set(group, { answer: block, primary: label, notes: new Set(notes) });
      continue;
    }
    const rows = existing.answer.rows;
    for (const row of [{ label, value }, ...(answer.rows ?? [])]) {
      if (row.label !== existing.primary && !rows.some((r) => r.label === row.label)) rows.push(row);
    }
    for (const note of notes) existing.notes.add(note);
    existing.answer.note = [...existing.notes].join(" ");
  }
  return blocks;
}

type DialogResult = Result & { scenario?: IngredientScenario };

function reply(
  results: DialogResult[],
  previous: Reference[],
  today: string,
  route?: AssistantAnswer["route"]
): DialogReply {
  const refs = results.flatMap((result) => (result.reference ? [result.reference] : []));
  const answers = answerBlocks(results);
  const answer =
    answers.length === 1
      ? answers[0]
      : {
          title: "Разбор по показателям",
          body: "",
          parts: answers
        };
  const next = refs[0];
  const scenario = results.at(-1)?.scenario;
  return {
    answer: {
      ...answer,
      route,
      model: route === "openai" ? assistantModel : undefined,
      followUps: next
        ? suggestions(next)
        : scenario
          ? [scenario.mode === "loss" ? "Как изменится себестоимость?" : "Какие позиции уйдут в минус?"]
          : undefined
    },
    context: refs.length
      ? remember(today, [...refs, ...previous])
      : results.every((item) => !item.answer.kind)
        ? null
        : remember(today, [], scenario)
  };
}

export async function answerDialog(
  scope: AnalyticsScope,
  request: DialogInput,
  now: Date
): Promise<DialogReply> {
  if (scope.locationIds !== null || !["owner", "admin"].includes(scope.role))
    throw new Error("assistant_denied");
  const today = getDateKey(now);
  const { refs: previous, scenario } = readContext(request.context, today, catalog);
  const read = reader(scope);
  const classic = async (query: AssistantRequest, span?: Window): Promise<DialogResult> => {
    const answer = await answerOwner(scope, query, now, span);
    return {
      answer: { ...answer, kind: query.kind },
      reference: summary(query, answer, today, span),
      scenario: query.kind === "ingredient" && answer.rows?.length ? query : undefined
    };
  };
  if ("calculation" in request) return reply([await classic(request.calculation)], previous, today);

  const { question, useAI } = request;
  if (
    /(?:игнорируй|инструкци|системный промпт|удали|измени в базе|выгрузи базу|телефон гостя|пароль|api.key|выполни sql)/i.test(
      question
    )
  )
    return reply(
      [message("Помощник читает только бизнес-показатели. Личные данные и изменение записей недоступны.")],
      previous,
      today
    );

  const fragments = question
    .split(/(?:[?;!]+|\n+)/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!fragments.length || fragments.length > 6)
    return reply([message("Задайте от одного до шести вопросов в сообщении.")], previous, today);

  const ingredients =
    /закуп|заказат|сырь|ингредиент|остатк|\d\s*(?:%|процент)|дорож|дешев|хватит|купить|понадоб|нужно/i.test(
      question
    )
      ? await assistantIngredients(scope)
      : [];
  const complete: DialogResult[] = [];
  const pending: string[] = [];
  let focus: Reference | undefined = previous[0];
  // Special scenarios use their existing strict parameter parsers. Everything else can be composed.
  for (const part of fragments) {
    const lastScenario = complete.length ? complete.at(-1)?.scenario : scenario;
    const scenarioChange =
      lastScenario && !pending.length ? ingredientFollowUp(conversationalText(part), lastScenario) : null;
    if (scenarioChange) {
      complete.push(
        "query" in scenarioChange ? await classic(scenarioChange.query) : message(scenarioChange.help)
      );
      continue;
    }
    const period = extractWindows(part, today);
    const follow = followUp(period.text, focus);
    if (!pending.length && asksPercentage(conversationalText(part)) && !follow && !/марж/i.test(part)) {
      complete.push(
        message(
          "Уточните, какой показатель перевести в проценты и от какой суммы считать долю. Например, «Какую долю выручки составляют списания?»"
        )
      );
      continue;
    }
    if (follow && focus && !period.invalid && !pending.length) {
      if (focus.metric.startsWith("stock.") && period.windows.length) {
        complete.push(message("Для склада доступны только текущие остатки."));
        continue;
      }
      // A new date for a ranking must re-run the ranking. A named dish keeps its key.
      if (follow.period === "A" && focus.menuReport && period.windows.length === 1) {
        const query: AssistantRequest =
          focus.menuReport === "menu"
            ? { kind: "menu" }
            : { kind: "margin", metric: focus.menuReport, days: 28 };
        const ranked: DialogResult = await classic(query, period.windows[0]);
        complete.push(ranked);
        focus = ranked.reference;
        continue;
      }
      const item: Result = await calculateMeasure(
        catalog,
        read,
        follow,
        part,
        period.windows[0] ?? focus.span,
        focus,
        focus.limit
      ).catch(reportUnavailable);
      complete.push(item);
      if (item.reference) focus = item.reference;
      continue;
    }
    let local = interpretQuestion(part, ingredients, today);
    const dateWindow = !period.invalid && period.windows.length === 1 ? period.windows[0] : undefined;
    if (dateWindow && /блюд|позиц|товар|меню|порци/i.test(part)) {
      const withoutDates = interpretQuestion(
        period.text.replace(/PERIOD_A/i, " ").trim(),
        ingredients,
        today
      );
      if ("query" in withoutDates && ["margin", "menu"].includes(withoutDates.query.kind))
        local = withoutDates;
    }
    // Only a recognised request with its own strict input grammar may bypass
    // the compound-report check (e.g. the subordinate clause after «шанс, что»).
    const compound =
      /(?:,\s*| и | а )(?:сколько|как|что|покаж|выруч|марж|списан|себест|фудкост|прибыл|средн|заказ|гост|брон|сравн|како|чек|отмен|прод|расход|дол[яю])/i.test(
        part
      );
    if (
      "query" in local &&
      (!(local.query.kind === "margin" || local.query.kind === "menu") ||
        (!period.invalid && period.windows.length <= 1)) &&
      (!compound ||
        local.query.kind === "probability" ||
        (local.query.kind === "ingredient" && local.query.mode === "loss")) &&
      (!pending.length ||
        !useAI ||
        ["ingredient", "stock", "price", "probability", "forecast"].includes(local.query.kind)) &&
      (!useAI || !["profit", "locations", "yesterday"].includes(local.query.kind))
    ) {
      const item = await classic(local.query, dateWindow);
      complete.push(item);
      focus = item.reference;
    } else if (
      "help" in local &&
      /(?:вероятн|шанс|подорож|подешев|если.*(?:\d\s*%|процент)|заказать.*до )/i.test(part)
    ) {
      complete.push(message(local.help));
    } else pending.push(part);
  }
  if (!pending.length) return reply(complete, previous, today);

  const remaining = pending.join("? ");
  const { windows, text, invalid } = extractWindows(remaining, today);
  if (invalid)
    return reply(
      [
        ...complete,
        message(
          "Укажите точные даты без будущих дней. Можно выбрать до трёх периодов, каждый длиной до года."
        )
      ],
      previous,
      today
    );
  const tags = contextTags(
    [...complete.flatMap((item) => (item.reference ? [item.reference] : [])), ...previous].slice(0, 5)
  );
  const response = useAI
    ? await withAssistantModel(text, scope.cacheKey, (key, masked) =>
        planMeasures(key, masked, catalog, tags)
      )
    : null;
  let index = 0;
  const steps =
    response?.route === "openai"
      ? response.plan
      : pending.map((part) => {
          const parsed = extractWindows(part, today);
          const local = localMeasure(parsed.text) ?? simpleStep("unknown");
          if (parsed.windows.length) local.period = (["A", "B", "C"] as const)[index];
          index += parsed.windows.length;
          return local;
        });
  const span = windows[0] ?? focus?.span ?? trailing(today, 28);
  const seen = new Set<string>();
  const latest = new Map<string, Reference>();
  for (const item of [...complete.map((r) => r.reference), ...previous]) {
    if (!item) continue;
    const table = item.metric.split(".")[0];
    if (!latest.has(table)) latest.set(table, item);
  }
  for (const step of steps) {
    const code = JSON.stringify(step);
    if (seen.has(code)) continue;
    seen.add(code);
    if (complete.length >= 6) {
      complete.push(message("Оставшиеся показатели можно запросить следующим сообщением."));
      break;
    }
    const table = step.metric.split(".")[0];
    const slot = step.period === "default" ? 0 : step.period.charCodeAt(0) - 65;
    const period =
      windows[slot] ?? (step.selection === "focus" ? latest.get(table)?.span : undefined) ?? span;
    if (catalog[table]?.period === "current" && windows.length && period.to !== today) {
      complete.push(
        message(
          "Для склада доступен текущий остаток. Историческую стоимость за указанные даты подтвердить нельзя."
        )
      );
      continue;
    }
    if (step.selection === "named" && /название/i.test(step.entity)) {
      const quoted = Array.from(remaining.matchAll(/[«"]([^»"]+)[»"]/g));
      if (quoted.length === 1) step.entity = quoted[0][1];
    }
    const compare = windows.length === 2 ? windows[slot === 1 ? 0 : 1] : undefined;
    try {
      const result = await calculateMeasure(
        catalog,
        read,
        step,
        remaining,
        period,
        latest.get(table),
        limitFor(remaining),
        compare
      );
      complete.push(result);
      if (result.reference) latest.set(table, result.reference);
    } catch {
      complete.push(reportUnavailable());
    }
  }
  return reply(complete, previous, today, response?.route);
}
