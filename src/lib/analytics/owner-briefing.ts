import "server-only";

import { people, plural } from "@/lib/reservations/model";
import { getPostgresSql } from "@/lib/postgres/server";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { revenueProbability } from "./assistant-probability";
import type { Window } from "./assistant-periods";
import { marginAnswer } from "./assistant-margin";
import { ingredientScenario } from "./assistant-ingredient";
import { getForecastData } from "./forecast";
import { calculateForecast, type ForecastData } from "./forecast-math";
import {
  comparisonMonths,
  type AssistantAnswer,
  type AssistantRequest,
  type IngredientOption
} from "./advisor";
import { addCalendarDays, getAnalyticsRange, getDateKey, startOfZonedDay } from "./periods";
import { parseAnalyticsFilters } from "./filters";
import { financialInputs, loadTrade } from "./trade";
import { baseChange, incomeStatement, reportCosts, simulateBusiness, summarizeTrade } from "./trade-math";
import { menuMatrix } from "./menu-math";
import { loadMenu } from "./menu-report";
import { getPurchasePlanning } from "./planning";
import type { AnalyticsScope } from "./types";
import type { ReportInput } from "./workspace";

const rub = (n: number | null) => (n === null ? "—" : formatRub(n));
const signed = (n: number) => (n >= 0.5 ? "+" : "") + rub(Math.abs(n) < 0.5 ? 0 : n);
const report = (title: string, slug: string, input: ReportInput) => {
  const f = input.filters;
  const params = new URLSearchParams({ period: f.period, from: f.dateFrom!, to: f.dateTo! });
  return { label: title, href: "/admin/analytics/" + slug + "?" + params.toString() };
};
const quantity = (q: number | null, unit: string) =>
  q === null
    ? "—"
    : formatNumber(q / (unit === "pcs" ? 1 : 1000), 3) +
      " " +
      (unit === "g" ? "кг" : unit === "ml" ? "л" : "шт.");
const rangeInput = (scope: AnalyticsScope, start: string, daysOrEnd: number | string): ReportInput => {
  const end = typeof daysOrEnd === "number" ? addCalendarDays(start, daysOrEnd - 1) : daysOrEnd;
  const filters = parseAnalyticsFilters({ period: "custom", from: start, to: end });
  return { filters, scope, range: getAnalyticsRange({ period: "custom", dateFrom: start, dateTo: end }) };
};

function checkAccess(scope: AnalyticsScope) {
  if (scope.locationIds !== null || !["owner", "admin"].includes(scope.role))
    throw new Error("owner_briefing_denied");
}

function daySales(data: ForecastData, key: string) {
  const rows = data.days.find((d) => d.date === key)?.channels ?? [];
  return {
    sales: rows.reduce((s, c) => s + c.orders, 0),
    revenue: rows.reduce((s, c) => s + c.revenue, 0),
    available: rows.length > 0
  };
}

async function reservations(today: string, now: Date) {
  const [booking] = await getPostgresSql()<{ bookings: number; guests: number; preorders: number }[]>`
    select count(*)::int as bookings,coalesce(sum(guests),0)::int as guests,
      count(*) filter(where jsonb_typeof(preorder)='array' and preorder<>'[]'::jsonb)::integer as preorders
    from public.dining_reservations where starts_at>=${now} and starts_at<${startOfZonedDay(addCalendarDays(today, 1))}
      and status='confirmed'
  `;
  return booking;
}

export async function assistantIngredients(scope: AnalyticsScope) {
  checkAccess(scope);
  return getPostgresSql()<
    IngredientOption[]
  >`select id::text,name,unit from public.ingredients where is_active order by name,id`;
}

export async function ownerBriefing(scope: AnalyticsScope, now = new Date()) {
  checkAccess(scope);
  const today = getDateKey(now);
  const [finance, booking, ingredients] = await Promise.all([
    getForecastData(scope, now),
    reservations(today, now),
    assistantIngredients(scope)
  ]);
  const forecast = calculateForecast(finance, finance.savedGoal);
  const yesterday = daySales(finance, addCalendarDays(today, -1));
  const weekAgo = daySales(finance, addCalendarDays(today, -8));
  return {
    today,
    ingredients,
    booking,
    yesterday,
    weekAgo,
    goal: finance.savedGoal,
    forecast: forecast.projectedProfit,
    updatedAt: now.toLocaleTimeString("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Moscow"
    })
  };
}

export type Briefing = Awaited<ReturnType<typeof ownerBriefing>>;

async function compareProfit(scope: AnalyticsScope, today: string): Promise<AssistantAnswer> {
  const { current, previous, count } = comparisonMonths(today);
  const now = rangeInput(scope, current, count),
    then = rangeInput(scope, previous, count);
  const [a, b] = await Promise.all([financialInputs(now), financialInputs(then)]);
  const links = [report("Текущий расчёт", "profit", now), report("Предыдущий расчёт", "profit", then)];
  const title = now.range.label + " и " + then.range.label;
  if (
    !a.totals.sales ||
    !b.totals.sales ||
    !a.totals.costed ||
    !b.totals.costed ||
    a.totals.missing ||
    b.totals.missing
  ) {
    return {
      title: "Пока нельзя надёжно сравнить прибыль",
      body: "Проверьте продажи и себестоимость в обоих периодах. " + title + ".",
      links
    };
  }
  const x = a.totals,
    y = b.totals;
  const useCosts = !!a.expenses && !!b.expenses;
  const currentResult = incomeStatement(x, reportCosts(useCosts ? a.expenses : null));
  const oldResult = incomeStatement(y, reportCosts(useCosts ? b.expenses : null));
  const variation = currentResult.operating - oldResult.operating;
  const volume = ((x.sales - y.sales) * y.gross) / y.sales;
  const factors = [
    { label: "Количество продаж", amount: volume },
    { label: "Прибыль с продажи, включая возвраты", amount: x.gross - y.gross - volume },
    { label: "Плата за доставку", amount: x.deliveryFees - y.deliveryFees },
    {
      label: "Процентные и постоянные расходы",
      amount:
        oldResult.commissions + oldResult.fixedOpex - currentResult.commissions - currentResult.fixedOpex
    }
  ].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const leader = factors.find((f) => f.amount * variation > 0);
  return {
    title:
      (useCosts ? "Операционный результат" : "Результат с доставкой до расходов") +
      (Math.abs(variation) < 0.5
        ? " почти без изменений"
        : variation > 0
          ? " вырос на " + rub(variation)
          : " снизился на " + rub(-variation)),
    body:
      title +
      ". Было " +
      rub(oldResult.operating) +
      ", стало " +
      rub(currentResult.operating) +
      ". " +
      (leader
        ? "Наибольший вклад в это изменение даёт показатель «" + leader.label.toLowerCase() + "»."
        : ""),
    rows: factors.map((f) => ({ label: f.label, value: signed(f.amount) })),
    note:
      "Равное число полных дней с начала каждого месяца. Вклад числа продаж оценён по прежней прибыли с продажи. " +
      (useCosts
        ? "Для обоих периодов применены текущие ставки расходов."
        : "Расходы заведения не настроены и исключены.") +
      (x.estimated + y.estimated > 0 ? " Часть себестоимости оценочная." : ""),
    links
  };
}

async function compareLocations(input: ReportInput): Promise<AssistantAnswer> {
  const rows = await loadTrade(input, true);
  const locations = Array.from(
    new Map(rows.filter((c) => c.locationId).map((r) => [r.locationId, r.locationName])),
    ([id, name]) => {
      const t = summarizeTrade(rows.filter((r) => r.locationId === id));
      return { id, name, t, perSale: t.sales > 0 && !t.missing && t.costed > 0 ? t.gross / t.sales : null };
    }
  );
  const known = locations.filter((row) => row.perSale !== null).sort((a, b) => b.perSale! - a.perSale!);
  const winner = known[0];
  const tied = known.length > 1 && Math.abs(winner.perSale! - known[1].perSale!) < 0.01;
  return {
    title:
      known.length < 2
        ? "Для сравнения нужны две точки с полной себестоимостью"
        : tied
          ? "У лидеров одинаковая прибыль с продажи"
          : "Больше всего с продажи приносит «" + winner.name + "»",
    body:
      input.range.label +
      ". Сравниваю валовую прибыль блюд на одну продажу после скидок и возвратов. Общие расходы сети между точками не распределены.",
    rows: known.slice(0, 8).map((r) => ({
      label:
        r.name + " · " + formatNumber(r.t.sales) + " " + plural(r.t.sales, ["продажа", "продажи", "продаж"]),
      value: formatRub(r.perSale, 2)
    })),
    note:
      (locations.length > known.length
        ? "Точек без сопоставимых данных — " + (locations.length - known.length) + ". "
        : "") +
      (known.some((l) => l.t.estimated > 0) ? "Есть оценочные затраты. " : "") +
      "Выручка доставки исключена.",
    links: known.slice(0, 3).map((r) => ({
      label: "Прибыль · " + r.name,
      href: report("", "profit", input).href + "&location=" + encodeURIComponent(r.id)
    }))
  };
}

export async function answerOwner(
  scope: AnalyticsScope,
  request: AssistantRequest,
  now = new Date(),
  menuWindow?: Window
): Promise<AssistantAnswer> {
  checkAccess(scope);
  const today = getDateKey(now);
  const days = request.kind === "margin" ? request.days : 28;
  const input =
    menuWindow && (request.kind === "margin" || request.kind === "menu")
      ? rangeInput(scope, menuWindow.from, menuWindow.to)
      : rangeInput(scope, addCalendarDays(today, -days), days);
  switch (request.kind) {
    case "probability":
      return revenueProbability(scope, today, request.threshold);
    case "ingredient":
      return ingredientScenario(scope, request.ingredient, request.percent, request.mode);
    case "profit":
      return compareProfit(scope, today);
    case "locations":
      return compareLocations(input);
    case "margin": {
      const { rows } = await loadMenu(input);
      return {
        ...marginAnswer(rows, request.metric, input.range.label),
        links: [report("Сверить в матрице меню", "menu", input)]
      };
    }
    case "menu": {
      const { rows } = await loadMenu(input);
      const result = menuMatrix(rows, "");
      const candidates = result.items
        .filter((r) => r.segment === "review")
        .sort((a, b) => a.profit! - b.profit!);
      const first = candidates.at(0);
      const pair = first?.pairs[0];
      return {
        focusKey: first?.key,
        title:
          result.comparable < 2
            ? "Пока мало данных для сравнения блюд"
            : first
              ? "Сначала проверьте «" + first.name + "»"
              : "Явных кандидатов на пересмотр нет",
        body:
          input.range.label +
          ". " +
          (first
            ? "Продажи этих блюд и прибыль с порции ниже порогов меню. " +
              (pair
                ? "Частая пара — «" +
                  first.name +
                  "» и «" +
                  pair.name +
                  "». Совместных чеков — " +
                  formatNumber(pair.orders) +
                  "."
                : "Проверьте, были ли они доступны весь период.")
            : "Для отбора нужны блюда с низкой популярностью и низкой прибылью с порции."),
        rows: candidates.slice(0, 4).map((row) => ({
          label: row.name + " · " + formatNumber(row.sold, 2) + " порц.",
          value: formatRub(row.unitProfit, 2) + " / порц."
        })),
        note:
          "Порог популярности — " +
          formatNumber(result.cutoff, 1) +
          " порц., прибыли — " +
          formatRub(result.mean, 2) +
          " с порции. Блюда без подтверждённой калькуляции пропущены." +
          (rows.some((r) => r.estimated) ? " Есть оценочные затраты." : ""),
        links: [report("Открыть матрицу меню", "menu", input)]
      };
    }
    case "price": {
      const data = await financialInputs({
        ...input,
        filters: { ...input.filters, foodCostBasis: "current" }
      });
      const model = simulateBusiness(
        data.totals,
        reportCosts(data.expenses),
        { ...baseChange, price: request.percent },
        data.days
      );
      const links = [
        {
          label: "Изменить условия",
          href: report("", "scenarios", input).href + "&mode=business&price=" + request.percent
        }
      ];
      if (!data.totals.sales || !data.totals.costed)
        return {
          title: "Для расчёта не хватает данных",
          body: "Проверьте продажи, состав блюд и цены ингредиентов за период " + input.range.label + ".",
          links
        };
      return {
        title: "Результат за 28 дней изменился бы на " + signed(model.change),
        body:
          "Если изменить все цены на " +
          formatPercent(request.percent) +
          " при прежнем количестве продаж и составе чека. База расчёта — " +
          input.range.label +
          ".",
        rows: [
          { label: "До изменения", value: rub(model.baseline.operating) },
          { label: "После изменения", value: rub(model.operating) },
          ...(model.baseline.operating > 0
            ? [
                {
                  label: "Изменение к исходному результату",
                  value: formatPercent((model.change * 100) / model.baseline.operating, 2)
                }
              ]
            : []),
          { label: "Продаж для сохранения результата", value: formatNumber(model.toMaintain) }
        ],
        note:
          "По текущей себестоимости для " +
          formatPercent(data.totals.coverage) +
          " оборота. Спрос может измениться. " +
          (data.totals.missing ? "Позиции без себестоимости исключены. " : "") +
          (model.baseline.operating <= 0
            ? "Процент изменения результата не рассчитан из-за нулевой или отрицательной базы. "
            : "") +
          (data.expenses
            ? "Ставки расходов взяты из экономики заведения."
            : "Расходы не заданы, в расчёте они равны нулю."),
        links
      };
    }
    case "stock": {
      const plan = await getPurchasePlanning({ history: 28, horizon: request.horizon, bufferDays: 1 }, now);
      const row = plan.rows.find((r) => r.id === request.ingredient);
      const through = addCalendarDays(today, request.horizon - 1);
      const links = [
        {
          label: "Сверить план закупок",
          href: "/admin/analytics/planning?days=" + request.horizon + "&history=28&buffer=1"
        }
      ];
      if (
        !row ||
        row.productionIssue ||
        row.purchase === null ||
        (!plan.activeDays && !plan.confirmedUnits)
      ) {
        const name =
          row?.name ?? (await assistantIngredients(scope)).find((i) => i.id === request.ingredient)?.name;
        if (!name) return { title: "Ингредиент не найден", body: "Выберите активный ингредиент.", links };
        const reason = !row
          ? "В плане нет расчёта спроса по этому ингредиенту. Проверьте связь с техкартой и наличие продаж или предзаказов блюда."
          : row.productionIssue ||
            (row.purchase === null
              ? "Проверьте складской остаток и единицу измерения в карточке ингредиента."
              : "Для прогноза нужны продажи за последние 28 дней или подтверждённые предзаказы.");
        return { title: name + " · недостаточно данных для закупки", body: reason, links };
      }
      const end = new Date(through + "T12:00:00Z").toLocaleDateString("ru-RU", {
        day: "numeric",
        month: "long",
        timeZone: "UTC"
      });
      return {
        title:
          row.name +
          " · " +
          (row.productionRecipeId
            ? "партий к выпуску — " + formatNumber(row.productionBatches)
            : row.purchase === 0
              ? "запаса хватит"
              : "закажите " + quantity(row.purchase, row.unit)),
        body:
          "С сегодняшнего дня по " +
          end +
          " включительно. Учитываю прогноз по дням недели, подтверждённые предзаказы, складской минимум и ещё один день запаса.",
        rows: [
          { label: "Спрос за период", value: quantity(row.demand, row.unit) },
          { label: "Нужно с запасом", value: quantity(row.target, row.unit) },
          { label: "Свободно на складе", value: quantity(row.available, row.unit) },
          ...(!row.productionRecipeId && row.purchase > 0
            ? [
                { label: "Упаковки", value: formatNumber(row.packages) },
                { label: "Стоимость закупки", value: rub(row.budget) }
              ]
            : [])
        ],
        note:
          "База — " +
          plan.activeDays +
          " " +
          plural(plan.activeDays, ["день", "дня", "дней"]) +
          " с продажами из 28. " +
          (plan.budgetComplete ? "" : "План неполный. Проверьте пропущенные позиции, цены и фасовки."),
        links
      };
    }
    case "hall": {
      const booked = await reservations(today, now);
      return {
        title: "Сегодня по брони ещё " + people(booked.guests),
        body:
          "Предстоящих подтверждённых броней — " +
          booked.bookings +
          ". С предзаказом — " +
          booked.preorders +
          ". Уже начавшиеся визиты не включены.",
        links: [{ label: "Открыть зал", href: "/admin/reservations" }]
      };
    }
    case "yesterday": {
      const data = await getForecastData(scope, now);
      const current = daySales(data, addCalendarDays(today, -1)),
        prev = daySales(data, addCalendarDays(today, -8));
      return {
        title: current.available
          ? "Выручка за вчера — " + rub(current.revenue)
          : "За вчера нет данных о продажах",
        body:
          current.available && prev.available
            ? "Разница с тем же днём прошлой недели — " + signed(current.revenue - prev.revenue) + "."
            : "Для сравнения нужны данные обеих недель.",
        rows: [
          { label: "Выручка неделей ранее", value: prev.available ? rub(prev.revenue) : "—" },
          ...(current.available && prev.available && prev.revenue > 0
            ? [
                {
                  label: "Изменение выручки",
                  value: formatPercent(((current.revenue - prev.revenue) * 100) / prev.revenue)
                }
              ]
            : []),
          { label: "Продаж вчера", value: current.available ? formatNumber(current.sales) : "—" },
          { label: "Продаж неделей ранее", value: prev.available ? formatNumber(prev.sales) : "—" }
        ],
        links: [{ label: "Сверить выручку", href: "/admin/analytics?period=yesterday&compare=previous_week" }]
      };
    }
    case "forecast": {
      const data = await getForecastData(scope, now);
      const model = calculateForecast(data, data.savedGoal);
      return {
        title:
          model.projectedProfit === null
            ? "Пока не хватает данных для прибыли"
            : "Прогноз операционной прибыли — " + rub(model.projectedProfit),
        body:
          "По результатам текущего месяца и спросу в те же дни недели за предыдущие 28 дней. " +
          (model.goalGap === null
            ? data.savedGoal === null
              ? "Цель ещё не сохранена."
              : "Проверьте настройки расходов и данные о продажах."
            : model.goalGap > 0
              ? "До сохранённой цели по прибыли не хватает " + rub(model.goalGap) + "."
              : "По прогнозу цель достижима."),
        rows: [
          {
            label: "Выручка с начала месяца",
            value: data.days.some((d) => d.date >= data.monthStart) ? rub(model.actual.revenue) : "—"
          },
          { label: "Прогноз выручки", value: rub(model.projectedRevenue) },
          ...(data.savedGoal !== null
            ? [
                { label: "Цель по прибыли", value: rub(data.savedGoal) },
                { label: "Осталось выручить для цели", value: rub(model.requiredRemainingRevenue) }
              ]
            : [])
        ],
        links: [{ label: "Открыть прогноз", href: "/admin/analytics/forecast" }]
      };
    }
  }
}
