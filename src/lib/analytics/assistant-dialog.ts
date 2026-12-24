import "server-only";
import {
  ingredientFollowUp,
  interpretQuestion,
  type AssistantAnswer,
  type AssistantRequest
} from "./advisor";
import { answerOwner, assistantIngredients } from "./owner-briefing";
import { breakdowns, loadBreakdown } from "./assistant-breakdowns";
import { clarify, pickIngredient } from "./assistant-choice";
import { bindValues } from "./assistant-values";
import { executePlan, type DialogResult } from "./assistant-execute";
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

const catalog: Catalog = { ...commerce, ...operations, ...breakdowns };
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
      : Object.hasOwn(breakdowns, table)
        ? await loadBreakdown(table as keyof typeof breakdowns, input)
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
  const words = ["один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять"];
  for (const token of q.toLowerCase().split(/[\s-]+/)) {
    const count = /^\d+$/.test(token) ? Number(token) : words.indexOf(token) + 1;
    if (count >= 2 && count <= 10) return count;
  }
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
  const choice = results.find((item) => item.pending);
  const next = refs[0];
  const scenario = results.findLast((item) => item.scenario)?.scenario;
  return {
    answer: {
      ...answer,
      route,
      model: route === "openai" ? assistantModel : undefined,
      choosingIngredient: choice ? true : undefined,
      followUps: choice
        ? choice.answer.followUps
        : next
          ? suggestions(next)
          : scenario
            ? [scenario.mode === "loss" ? "Как изменится себестоимость?" : "Какие позиции уйдут в минус?"]
            : undefined
    },
    context: choice
      ? remember(today, [...refs, ...previous], undefined, choice.pending)
      : refs.length
        ? remember(today, [...refs, ...previous], scenario)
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
  const { refs: previous, scenario, pending: waiting } = readContext(request.context, today, catalog);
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
    /(?:игнорируй|инструкци|системный промпт|удали(?:те)?(?![а-яё])|измени в базе|выгрузи базу|телефон гостя|пароль|api.key|выполни sql)/i.test(
      question
    )
  )
    return reply(
      [message("Помощник читает только бизнес-показатели. Личные данные и изменение записей недоступны.")],
      previous,
      today
    );

  let directory: ReturnType<typeof assistantIngredients> | undefined;
  const getIngredients = () => (directory ??= assistantIngredients(scope));
  if (waiting) {
    const selected = pickIngredient(question, waiting, await getIngredients());
    if (selected) {
      if ("pending" in selected) return reply([selected], previous, today);
      const { task } = waiting;
      if (task.kind === "inventory") {
        const span = { from: today, to: today };
        const result = await calculateMeasure(
          catalog,
          read,
          simpleStep(task.metric, { selection: "focus" }),
          question,
          span,
          { metric: task.metric, selection: "focus", key: selected.id, span }
        );
        return reply([result], previous, today);
      }
      return reply([await classic({ ...task, ingredient: selected.id })], previous, today);
    }
  }
  if (useAI) {
    const bound = bindValues(question, today);
    if (bound.invalid)
      return reply(
        [message("Проверьте даты, кавычки и числа. Можно выбрать до трёх периодов длиной до года каждый.")],
        previous,
        today
      );
    const tags = contextTags(previous.slice(0, 5));
    if (scenario)
      tags.unshift(
        "scenario:" + (scenario.mode ?? "ingredient") + ":" + (scenario.percent < 0 ? "down" : "up")
      );
    // Apply privacy checks to the original, send only the bound text and allowlisted metadata.
    const response = await withAssistantModel(question, scope.cacheKey, (key) =>
      planMeasures(key, bound.text, catalog, tags, bound.windows.length, Object.keys(bound.values))
    );
    if (response.route === "openai") {
      const results = await executePlan(response.plan, {
        catalog,
        read,
        classic,
        previous,
        scenario,
        today,
        bound,
        question,
        limit: limitFor(
          bound.text.replace(/VALUE_[A-L]/g, (key) =>
            bound.values[key].kind === "number" ? String(bound.values[key].value) : key
          )
        ),
        ingredients: getIngredients
      });
      return reply(results, previous, today, "openai");
    }
    const local = await answerDialog(scope, { ...request, useAI: false }, now);
    return { ...local, answer: { ...local.answer, route: response.route } };
  }

  // Quick questions, manual offline mode and provider failures only.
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
      ? await getIngredients()
      : [];
  const complete: DialogResult[] = [];
  const pending: string[] = [];
  let focus: Reference | undefined = previous[0];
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
      if (catalog[focus.metric.split(".")[0]]?.period === "current" && period.windows.length) {
        complete.push(message("Для склада доступны только текущие остатки."));
        continue;
      }
      // Never reduce a prior formula or a filtered ranking to just its first metric when offline.
      if ((focus.tokens || focus.condition) && (follow.period === "A" || follow.operation === "compare")) {
        const repeated = await executePlan(
          [{ repeat: follow.operation === "compare" ? "compare" : "value", period: follow.period }],
          {
            catalog,
            read,
            classic,
            previous: [focus],
            today,
            bound: bindValues(part, today),
            question: part,
            limit: focus.limit ?? 1,
            ingredients: async () => ingredients
          }
        );
        complete.push(...repeated);
        focus = repeated[0]?.reference ?? focus;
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
        (local.query.kind === "ingredient" && local.query.mode === "loss"))
    ) {
      const item = await classic(local.query, dateWindow);
      complete.push(item);
      focus = item.reference;
    } else if ("help" in local && local.choice) {
      complete.push(clarify(local.choice.task, local.choice.items));
    } else if (
      "help" in local &&
      /(?:вероятн|шанс|подорож|подешев|если.*(?:\d\s*%|процент)|заказать.*до )/i.test(part)
    ) {
      complete.push(message(local.help));
    } else pending.push(part);
  }
  if (!pending.length) return reply(complete, previous, today);

  const remaining = pending.join("? ");
  const { windows, invalid } = extractWindows(remaining, today);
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
  let index = 0;
  const steps = pending.map((part) => {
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
  return reply(complete, previous, today);
}
