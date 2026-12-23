"use client";

import { SortBody, SortHeader, TableSort } from "@/components/admin/TableSort";
import Link from "next/link";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, AlertTriangle, CalendarDays, Check, ChevronDown, Clock3, Package, ShoppingBasket, Wallet } from "lucide-react";
import { saveForecastGoalAction } from "@/app/admin/analytics/forecast/actions";
import { getChannelLabel } from "@/lib/analytics/channels";
import { calculateForecast, DEFAULT_PROFIT_SCENARIO, forecastDemandFactors, parseForecastTarget, type ForecastData, type ForecastDay, type ForecastGoalState, type ForecastModel } from "@/lib/analytics/forecast-math";
import { buildPurchasePlan } from "@/lib/analytics/planning-math";
import type { PlanningDataset } from "@/lib/analytics/planning";
import { formatNumber } from "@/lib/format";
import { formatEconomicsDraft } from "@/lib/economics-input";
import { AnalyticsRefreshButton } from "./AnalyticsRefreshButton";
import { ForecastScenarioPanel } from "./ForecastScenarioPanel";
import styles from "./ForecastReport.module.css";

const initialGoalState: ForecastGoalState = { status: "idle", message: "", target: null, updatedAt: null };
const HORIZON = 7;
const BUFFER_DAYS = 1;
const money = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : `${formatNumber(value, 0)} ₽`;
const units = (value: number | null, precision = 0) => value === null || !Number.isFinite(value) ? "—" : formatNumber(value, precision);
const targetUnits = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : units(Math.ceil(Math.max(0, value - 1e-9)));
const percent = (value: number | null) => value === null ? "—" : `${formatNumber(value, 1)}%`;
const dateFormatter = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDateFormatter = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" });
const monthFormatter = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
const compactNumber = new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 });
const asDate = (date: string) => new Date(`${date}T12:00:00Z`);
const shortDate = (date: string) => dateFormatter.format(asDate(date));
const fullDate = (date: string) => fullDateFormatter.format(asDate(date));
const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase("ru-RU") + value.slice(1);

function materialQuantity(value: number | null, unit: string) {
  if (value === null) return "—";
  if (unit === "g" && Math.abs(value) >= 1000) return `${units(value / 1000, 2)} кг`;
  if (unit === "ml" && Math.abs(value) >= 1000) return `${units(value / 1000, 2)} л`;
  return `${units(value, unit === "pcs" ? 1 : 0)} ${unit === "g" ? "г" : unit === "ml" ? "мл" : "шт."}`;
}

function Notice({ children, tone = "warning" }: { children: React.ReactNode; tone?: "warning" | "info" }) {
  return <div className={`${styles.notice} ${tone === "info" ? styles.info : styles.warning}`} role="status">
    {tone === "warning" ? <AlertTriangle size={18} aria-hidden="true" /> : <CalendarDays size={18} aria-hidden="true" />}
    <div>{children}</div>
  </div>;
}

function CumulativeChart({ days }: { days: ForecastDay[] }) {
  if (!days.some((day) => day.planRevenue !== null || day.actualRevenue || day.projectedRevenue)) {
    return <p className={styles.empty}>Пока нет данных для графика выручки.</p>;
  }
  const width = 840, height = 255, left = 66, right = 20, top = 18, bottom = 31;
  const x = (index: number) => left + index * (width - left - right) / Math.max(1, days.length - 1);
  const cumulative = (field: "planRevenue" | "actualRevenue" | "projectedRevenue") => {
    let total = 0;
    return days.flatMap((day, index) => {
      const value = day[field];
      if (value === null) return [];
      total += value;
      return [{ index, value: total }];
    });
  };
  const plan = cumulative("planRevenue");
  const actual = cumulative("actualRevenue");
  const projected = days.some((day) => day.state !== "closed" && day.projectedRevenue !== null)
    ? cumulative("projectedRevenue").filter((point) => point.index >= Math.max(0, days.findIndex((day) => day.state === "today") - 1)) : [];
  const all = [...plan, ...actual, ...projected];
  const maximum = Math.max(1, ...all.map((point) => point.value)) * 1.04;
  const minimum = Math.min(0, ...all.map((point) => point.value));
  const y = (value: number) => top + (maximum - value) * (height - top - bottom) / Math.max(1, maximum - minimum);
  const points = (series: typeof all) => series.map((point) => `${x(point.index)},${y(point.value)}`).join(" ");
  const ticks = Array.from({ length: 5 }, (_, index) => minimum + (maximum - minimum) * index / 4);
  const today = days.findIndex((day) => day.state === "today");
  return <>
    <div className={styles.chartLegend} aria-hidden="true">
      {plan.length > 0 ? <span><i className={styles.planLegend} />Исходный план</span> : null}
      <span><i className={styles.actualLegend} />Факт</span>
      {projected.length > 0 ? <span><i className={styles.projectionLegend} />Прогноз от сегодня</span> : null}
    </div>
    <div className={styles.chartScroll} tabIndex={0} role="region" aria-label="График прогноза выручки">
      <svg className={styles.chart} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="График накопленной выручки месяца: исходный план, факт и прогноз" >
        {ticks.map((tick, index) => <g key={index}>
          <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className={styles.chartGrid}/>
          <text x={left - 9} y={y(tick) + 4} textAnchor="end" className={styles.chartText}>{compactNumber.format(tick)} ₽</text>
        </g>)}
        {today >= 0 ? <line x1={x(today)} x2={x(today)} y1={top} y2={height - bottom} className={styles.todayMarker} /> : null}
        {plan.length > 0 ? <polyline points={points(plan)} className={styles.planLine}/> : null}
        {actual.length > 0 ? <polyline points={points(actual)} className={styles.actualLine}/> : null}
        {projected.length > 0 ? <polyline points={points(projected)} className={styles.projectionLine}/> : null}
        {actual.length > 0 ? <circle cx={x(actual.at(-1)!.index)} cy={y(actual.at(-1)!.value)} r="4" className={styles.actualDot}/> : null}
        {days.map((day, index) => (index === 0 || index === days.length - 1 || (index + 1) % 7 === 0 && index < days.length - 2) ? <text key={day.date} x={x(index)} y={height - 9} textAnchor={index === 0 ? "start" : index === days.length - 1 ? "end" : "middle"} className={styles.chartText}>{shortDate(day.date)}</text> : null)}
      </svg>
    </div>
  </>;
}

function ActualSummary({ model }: { model: ForecastModel }) {
  const { actual, history, historyDays } = model;
  return <div className={styles.summaryTable}>
    <div className={styles.scroll} role="region" tabIndex={0} aria-label="Сводка продаж и прогноза">
      <table className={styles.table}>
        <thead><tr><th scope="col">Показатель</th><th scope="col">Факт с начала месяца</th><th scope="col">В среднем по истории</th><th scope="col">На конец месяца</th></tr></thead>
        <tbody>
          <tr><th scope="row">Выручка после возвратов</th><td>{money(actual.revenue)}</td><td>{money(history.revenue / Math.max(1, historyDays))} / день</td><td>{money(model.projectedRevenue)}</td></tr>
          <tr><th scope="row">Завершённые заказы</th><td>{units(actual.orders)}</td><td>{units(history.orders / Math.max(1, historyDays), 1)} / день</td><td>{units(model.projectedOrders)}</td></tr>
          <tr><th scope="row">Чеки кассы</th><td>{units(actual.receipts)}</td><td>{units(history.receipts / Math.max(1, historyDays), 1)} / день</td><td>{units(model.projectedReceipts)}</td></tr>
          <tr><th scope="row">Средний чек по продажам</th><td>{money(actual.averageCheck)}</td><td>{money(history.averageCheck)}</td><td>{money(model.projectedAverageCheck)}</td></tr>
        </tbody>
      </table>
    </div>
    <p className={styles.note}>Чеки учитываются по каналу «Касса». Заказы включают все каналы. Средний чек — сумма продаж после скидок на завершённый заказ.</p>
  </div>;
}

function DayDetails({ day, dates, onSelect }: { day: ForecastDay; dates: ForecastDay[]; onSelect: (date: string) => void }) {
  const targetRevenue = day.state === "closed" ? day.planRevenue : day.requiredRevenue;
  const targetOrders = day.state === "closed" ? day.planOrders : day.requiredOrders;
  const targetReceipts = day.state === "closed" ? day.planReceipts : day.requiredReceipts;
  return <section className={styles.panel} id="forecast-day" tabIndex={-1} aria-labelledby="forecast-day-title">
    <header className={styles.sectionHeader}>
      <div><h2 id="forecast-day-title">План продаж на день</h2><p>{day.state === "closed" ? "Исходный план и итог дня" : day.state === "today" ? "Цель с учётом продаж сегодня" : "Обновлённая дневная цель"}</p></div>
      <label className={styles.daySelect}><span className={styles.srOnly}>Выберите день</span><select value={day.date} onChange={(event) => onSelect(event.target.value)}>{dates.map((item) => <option key={item.date} value={item.date}>{capitalize(fullDate(item.date))}{item.state === "today" ? " · сегодня" : ""}</option>)}</select></label>
    </header>
    <dl className={styles.dayMetrics}>
      <div><dt>Выручка к цели</dt><dd>{money(targetRevenue)}</dd><small>Факт {money(day.actualRevenue)}</small></div>
      <div><dt>Заказы к цели</dt><dd>{targetUnits(targetOrders)}</dd><small>Факт {units(day.actualOrders)}</small></div>
      <div><dt>Чеки кассы к цели</dt><dd>{targetUnits(targetReceipts)}</dd><small>Факт {units(day.actualReceipts)}</small></div>
      <div><dt>Средний чек по истории</dt><dd>{money(day.expectedAverageCheck)}</dd><small>Факт {money(day.actualAverageCheck)}</small></div>
    </dl>
    {day.state === "today" && day.requiredAdditionalRevenue !== null ? <p className={styles.accentNote}>До конца дня нужно ещё {money(day.requiredAdditionalRevenue)} выручки.</p> : null}
    <div className={styles.breakdownGrid}>
      <div className={styles.breakdown}>
        <h3>По каналам продаж</h3>
        <div className={styles.scroll} role="region" tabIndex={0} aria-label="Дневной план по каналам">
          <TableSort><table className={`${styles.table} ${styles.detailTable}`}>
            <thead><tr><SortHeader column="name">Канал</SortHeader><SortHeader column="target" defaultDirection="desc">Выручка к цели</SortHeader><SortHeader column="orders" defaultDirection="desc">Заказы</SortHeader><SortHeader column="actual" defaultDirection="desc">Факт, ₽</SortHeader></tr></thead>
            <SortBody emptyColSpan={4} rows={day.channels.map((row) => ({
              key: row.id,
              values: { name: getChannelLabel(row.id), target: row.targetRevenue, orders: row.targetOrders, actual: row.actualRevenue },
              content: <tr>
                <th scope="row">{getChannelLabel(row.id)}</th>
                <td>{money(row.targetRevenue)}</td>
                <td>{targetUnits(row.targetOrders)}<small>Чек {money(row.averageCheck)}</small></td>
                <td>{money(row.actualRevenue)}{row.actualOrders !== null ? <small>{units(row.actualOrders)} заказов</small> : null}</td>
              </tr>
            }))}/>
          </table></TableSort>
          {!day.channels.length ? <p className={styles.empty}>Нет истории по каналам этого дня.</p> : null}
        </div>
      </div>
      <div className={styles.breakdown}>
        <h3>По категориям меню</h3>
        <div className={styles.scroll} role="region" tabIndex={0} aria-label="Дневной план по категориям">
          <TableSort><table className={`${styles.table} ${styles.detailTable}`}>
            <thead><tr><SortHeader column="name">Категория</SortHeader><SortHeader column="target" defaultDirection="desc">Выручка к цели</SortHeader><SortHeader column="quantity" defaultDirection="desc">Позиции</SortHeader><SortHeader column="actual" defaultDirection="desc">Факт, ₽</SortHeader></tr></thead>
            <SortBody emptyColSpan={4} rows={day.categories.map((row) => ({
              key: row.id,
              values: { name: row.name, target: row.targetRevenue, quantity: row.targetQuantity, actual: row.actualRevenue },
              content: <tr>
                <th scope="row">{row.name}</th>
                <td>{money(row.targetRevenue)}</td>
                <td>{targetUnits(row.targetQuantity)}{row.averagePrice !== null ? <small>{money(row.averagePrice)} / поз.</small> : null}</td>
                <td>{money(row.actualRevenue)}{row.actualQuantity !== null ? <small>{units(row.actualQuantity, 1)} поз.</small> : null}</td>
              </tr>
            }))}/>
          </table></TableSort>
          {!day.categories.length ? <p className={styles.empty}>Нет истории по категориям этого дня.</p> : null}
        </div>
      </div>
    </div>
    <p className={styles.note}>Распределение выручки опирается на доли каналов и категорий в сопоставимые дни недели. Заказы и позиции — ориентиры с округлением вверх. Каналы и категории описывают одну цель продаж.</p>
  </section>;
}

function MonthlyPlan({ model, selectedDate, onSelect }: { model: ForecastModel; selectedDate: string; onSelect: (date: string) => void }) {
  const selected = model.days.find((day) => day.date === selectedDate) ?? model.days[0];
  const dailyScroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = dailyScroll.current;
    const row = container?.querySelector<HTMLTableRowElement>("tr[data-selected='true']");
    if (!container || !row) return;
    const headerHeight = container.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const rowTop = row.offsetTop;
    const visibleTop = container.scrollTop + headerHeight;
    const visibleBottom = container.scrollTop + container.clientHeight;
    if (rowTop < visibleTop || rowTop + row.offsetHeight > visibleBottom) {
      container.scrollTop = Math.max(0, rowTop - headerHeight - 20);
    }
  }, [selectedDate]);
  return <>
    <section className={styles.panel}>
      <header className={styles.sectionHeader}><div><h2>Динамика к цели</h2><p>Накопленная выручка за месяц</p></div></header>
      <CumulativeChart days={model.days}/>
      <ActualSummary model={model}/>
    </section>
    <section className={styles.panel} aria-labelledby="forecast-daily-title">
      <header className={styles.sectionHeader}><div><h2 id="forecast-daily-title">План и факт по дням</h2><p>Выберите дату, чтобы посмотреть целевые продажи по каналам и категориям.</p></div><span className={styles.caption}>Не завершено дней: {model.remainingDays}</span></header>
      <div ref={dailyScroll} className={`${styles.scroll} ${styles.dailyScroll}`} role="region" tabIndex={0} aria-label="План и факт по календарным дням">
        <TableSort><table className={`${styles.table} ${styles.dailyTable}`}>
          <thead><tr><SortHeader column="date">Дата</SortHeader><SortHeader column="plan" defaultDirection="desc">Исходный план</SortHeader><SortHeader column="actual" defaultDirection="desc">Факт</SortHeader><SortHeader column="difference" defaultDirection="desc">Отклонение</SortHeader><SortHeader column="projected" defaultDirection="desc">Прогноз</SortHeader><SortHeader column="required" defaultDirection="desc">Новая цель</SortHeader></tr></thead>
          <SortBody rows={model.days.map((day) => {
            const difference = day.actualRevenue !== null && day.planRevenue !== null ? day.actualRevenue - day.planRevenue : null;
            return {
              key: day.date,
              values: { date: day.date, plan: day.planRevenue, actual: day.actualRevenue, difference,
                projected: day.state === "closed" ? null : day.projectedRevenue, required: day.requiredRevenue },
              content: <tr data-selected={day.date === selectedDate} className={day.date === selectedDate ? styles.selectedRow : undefined}>
                <th scope="row"><button className={styles.dateButton} type="button" aria-pressed={day.date === selectedDate} aria-controls="forecast-day" onClick={() => {
                  onSelect(day.date);
                  requestAnimationFrame(() => {
                    const detail = document.getElementById("forecast-day");
                    detail?.focus({ preventScroll: true });
                    detail?.scrollIntoView({ block: "start" });
                  });
                }}>{shortDate(day.date)} <small>{day.state === "today" ? "Сегодня" : day.state === "future" ? "Ожидается" : "Закрыт"}</small></button></th>
                <td>{money(day.planRevenue)}</td>
                  <td>{money(day.actualRevenue)}</td>
                <td className={day.state === "closed" && difference !== null ? difference >= 0 ? styles.positive : styles.negative : undefined}>{difference === null ? "—" : `${difference > 0 ? "+" : ""}${money(difference)}`}</td>
                <td>{day.state === "closed" ? "—" : money(day.projectedRevenue)}</td><td className={styles.targetCell}>{money(day.requiredRevenue)}</td>
              </tr>
            };
          })}/>
        </table></TableSort>
      </div>
      <p className={styles.note}>Исходный план распределён по дням недели. Новая цель пересчитывается по текущему финансовому результату и оставшимся дням. Сегодня факт ещё меняется.</p>
    </section>
    {selected ? <DayDetails day={selected} dates={model.days} onSelect={onSelect} /> : null}
  </>;
}

function PlanningPreview({ planning, model }: { planning: PlanningDataset | null; model: ForecastModel }) {
  const [chosenBasis, setChosenBasis] = useState<"baseline" | "goal" | null>(null);
  const goalAvailable = model.goalDistributable && model.requiredRemainingRevenue !== null;
  const defaultBasis = goalAvailable && (model.requiredUpliftPercent ?? 0) > 0 ? "goal" : "baseline";
  const basis = goalAvailable ? chosenBasis ?? defaultBasis : "baseline";
  const plan = useMemo(() => planning ? buildPurchasePlan({
    ...planning, horizon: HORIZON, bufferDays: BUFFER_DAYS,
    futureFactors: basis === "goal" ? forecastDemandFactors(model, planning.futureDates, basis)
      : planning.futureDates.map((_, index) => index === 0 ? planning.remainingTodayFactor : 1)
  }) : null, [planning, model, basis]);
  const url = new URLSearchParams({ days: String(HORIZON), history: "28", buffer: String(BUFFER_DAYS), forecastBasis: basis });
  if (basis === "goal" && model.targetProfit !== null) url.set("forecastTarget", String(model.targetProfit));
  const detailHref = `/admin/analytics/planning?${url.toString()}`;
  if (!plan || !planning) return <section className={styles.panel}>
    <header className={styles.sectionHeader}><div><h2>Закупки и заготовки</h2><p>Потребность на ближайшую неделю</p></div></header>
    <p role="status" className={styles.empty}>Не удалось получить сведения о запасах. <Link className={styles.inlineLink} href="/admin/analytics/planning">Открыть план закупок</Link></p>
  </section>;
  const urgent = plan.rows.filter((row) => row.daysLeft !== null && row.daysLeft < HORIZON).length;
  const procurement = plan.rows.filter((row) => row.purchase === null || row.purchase > 0 || row.productionRecipeId && row.shortage && row.shortage > 0);
  const visibleProduction = plan.production.filter((row) => row.batches === null || row.batches > 0);
  return <section className={styles.panel} aria-labelledby="forecast-stock-title">
    <header className={styles.sectionHeader}><div><h2 id="forecast-stock-title">Закупки и заготовки</h2><p>{shortDate(planning.today)} — {shortDate(planning.futureDates[HORIZON - 1])} · запас ещё на {BUFFER_DAYS} день</p></div>
      <Link href={detailHref} className={styles.secondaryButton}>Подробный план <ArrowRight size={16} aria-hidden="true"/></Link>
    </header>
    <div className={styles.segmented} aria-label="Сценарий закупки">
      <button type="button" aria-pressed={basis === "baseline"} onClick={() => setChosenBasis("baseline")}>По прогнозу продаж</button>
      <button type="button" aria-pressed={basis === "goal"} disabled={!goalAvailable} onClick={() => setChosenBasis("goal")}>По цели прибыли</button>
    </div>
    {!goalAvailable ? <p className={styles.note}>Для сценария закупок по цели нужны сохранённые экономические вводные и достаточная история продаж.</p> : basis === "goal" && (model.requiredUpliftPercent ?? 0) < 0 ? <Notice tone="info">Целевой объём ниже ожидаемого спроса. Для покрытия обычного спроса выберите прогноз продаж.</Notice> : null}
    {basis === "goal" && planning.futureDates[HORIZON - 1] > (model.days.at(-1)?.date ?? "") ? <p className={styles.note}>Цель действует до конца текущего месяца. Для дат следующего месяца используется обычный прогноз продаж.</p> : null}
    <dl className={styles.dayMetrics}>
      <div><dt>{plan.budgetComplete ? "Бюджет закупки" : "Известная часть бюджета"}</dt><dd>{plan.rows.length ? money(plan.knownBudget) : "—"}</dd><small>{plan.budgetComplete ? "По текущим закупочным ценам" : "Есть неполные исходные данные"}</small></div>
      <div><dt>Риск дефицита</dt><dd className={urgent ? styles.negative : undefined}>{plan.rows.length ? units(urgent) : "—"}</dd><small>Ингредиентов на ближайшую неделю</small></div>
      <div><dt>Подтверждено в бронях</dt><dd>{planning.reservationCoverageAvailable ? units(plan.confirmedUnits) : "—"}</dd><small>Блюд в предзаказах</small></div>
      <div><dt>Производство</dt><dd>{plan.productionRecipeCount ? units(visibleProduction.filter((row) => row.batches !== null).reduce((total, row) => total + (row.batches ?? 0), 0)) : "—"}</dd><small>Партий по действующим картам</small></div>
    </dl>
    {planning.reservationCoverageAvailable ? <p className={styles.note}>Предзаказы подтверждённых будущих броней заменяют соответствующую часть обычного спроса по каждому блюду и дню. Сверх прогноза добавлено {units(plan.preorderUplift, 1)} поз. Брони остаются ожидаемыми визитами.</p>
      : <Notice>Данные о бронях недоступны. Потребность рассчитана по продажам.</Notice>}
    {!plan.budgetComplete ? <Notice><strong>Уточните данные для полного бюджета.</strong><p>Покрытие исторических продаж составом {percent(plan.coverage)}. Без остатка: {plan.missingStock}, без цены: {plan.missingPrices}, без упаковки: {plan.missingPackages}.{plan.confirmedUnitsWithBuffer > plan.coveredConfirmedUnitsWithBuffer ? ` Состав не подтверждён для ${units(plan.confirmedUnitsWithBuffer - plan.coveredConfirmedUnitsWithBuffer)} предзаказанных блюд с учётом запаса.` : ""} <Link className={styles.inlineLink} href={detailHref}>Подробная диагностика</Link></p></Notice> : null}
    <div className={styles.breakdown}>
      <h3><ShoppingBasket size={18} aria-hidden="true"/> Ингредиенты к пополнению</h3>
      {procurement.length ? <div>
        <TableSort searchLabel="Поиск по ингредиенту"><div className={`${styles.scroll} ${styles.dailyScroll}`} role="region" tabIndex={0} aria-label="Потребность в ингредиентах">
        <table className={`${styles.table} ${styles.dailyTable}`}>
          <thead><tr><SortHeader column="name">Ингредиент</SortHeader><SortHeader column="target" defaultDirection="desc">Потребность с запасом</SortHeader><SortHeader column="available" defaultDirection="desc">Доступно</SortHeader><SortHeader column="action">Действие</SortHeader><SortHeader column="budget" defaultDirection="desc">Сумма закупки</SortHeader></tr></thead>
          <SortBody emptyColSpan={5} rows={procurement.map((row) => ({
              key: row.id,
              values: { name: row.name, target: row.target, available: row.available,
                action: row.productionRecipeId ? "Выпуск" : row.purchase === null ? "Уточнить остаток" : "Купить", budget: row.productionRecipeId ? null : row.budget },
              content: <tr>
                <th scope="row">{row.name}</th>
                <td>{materialQuantity(row.target, row.unit)}</td>
                <td>{materialQuantity(row.available, row.unit)}</td>
                <td>{row.productionRecipeId ? row.productionIssue ? "Уточнить выпуск" : row.plannedOutput === null ? "Выпуск по карте" : `Выпуск ${materialQuantity(row.plannedOutput, row.unit)}` : row.purchase === null ? "Уточнить остаток" : `Купить ${materialQuantity(row.purchase, row.unit)}`}</td>
                <td>{row.productionRecipeId ? "—" : money(row.budget)}</td>
              </tr>
            }))}/>
        </table></div></TableSort>
        {procurement.length > 8 ? <Link href={detailHref} className={styles.tableMore}>Подробнее о закупках ({procurement.length}) <ArrowRight size={15} aria-hidden="true"/></Link> : null}
      </div> : <p className={styles.empty}>{plan.rows.length ? "По доступным остаткам пополнение пока не требуется." : "Пока нет рассчитанной потребности в сырье."}</p>}
    </div>
    <div className={styles.breakdown}>
      <header className={styles.sectionHeader}><h3><Package size={18} aria-hidden="true"/> План выпуска полуфабрикатов</h3><Link className={styles.inlineLink} href="/admin/production">Карты производства <ArrowRight size={15} aria-hidden="true"/></Link></header>
      {visibleProduction.length ? <div className={styles.scroll} role="region" tabIndex={0} aria-label="Производственные заготовки">
        <TableSort><table className={styles.table}>
          <thead><tr><SortHeader column="name">Карта выпуска</SortHeader><SortHeader column="batches" defaultDirection="desc">Партий с запасом</SortHeader><SortHeader column="output" defaultDirection="desc">Выход</SortHeader><SortHeader column="minutes" defaultDirection="desc">Время работы</SortHeader></tr></thead>
          <SortBody emptyColSpan={4} rows={visibleProduction.map((row) => ({
              key: row.id,
              values: { name: row.name, batches: row.batches, output: row.output, minutes: row.minutes },
              content: <tr>
            <th scope="row"><Link href={`/admin/production/${row.id}/edit`} className={styles.inlineLink}>{row.name}</Link>{row.issue ? <small>{row.issue}</small> : <details className={styles.rawDetails}><summary>Сырьё на выпуск</summary><ul>{row.raw.map((raw) => <li key={raw.ingredientId}>{raw.name} — {materialQuantity(raw.quantity, raw.unit)}</li>)}</ul></details>}</th>
            <td>{units(row.batches)}<small>На период: {units(row.batchesInHorizon)}</small></td>
                <td>{materialQuantity(row.output, row.unit)}{row.portions !== null ? <small>{units(row.portions)} порций</small> : null}</td>
                <td>{row.minutes === null ? "—" : `${units(row.minutes)} мин`}</td>
          </tr>
            }))}/>
        </table></TableSort>
      </div> : <p className={styles.empty}>{plan.productionRecipeCount ? "Планируемого дефицита по действующим картам нет." : <>Добавьте производственную карту с сырьём и выходом партии. <Link className={styles.inlineLink} href="/admin/production/new">Создать карту</Link></>}</p>}
      <p className={styles.note}>Сырьё для рассчитанного выпуска входит в потребность закупки. Время выпуска показано по длительности партий без расписания оборудования и персонала.</p>
    </div>
  </section>;
}

function Assumptions({ data, model }: { data: ForecastData; model: ForecastModel }) {
  const economics = data.economics;
  return <details className={`${styles.panel} ${styles.assumptions}`}>
    <summary><div><h2>Из чего складывается прогноз</h2><span>История, себестоимость и расходы</span></div><ChevronDown size={20} aria-hidden="true"/></summary>
    <div className={styles.assumptionBody}>
      <div>
        <h3>Модель продаж</h3>
        <p>Прогноз использует последние {model.historyDays} завершённых календарных дней ({shortDate(data.historyFrom)} — {shortDate(data.today)} без сегодняшнего дня). Дней с продажами: {model.activeHistoryDays}. Выручка, заказы и переменные расходы усредняются по дням недели. Ожидаемые возвраты уменьшают прогноз, а продажи к цели распределяются по дням с положительным спросом. Для сегодняшнего дня оставшаяся доля спроса ограничена объёмом заказов после текущего времени в сопоставимые дни.</p>
        <p>Исходный ориентир к цели рассчитан по {model.planHistoryAvailable ? "четырём неделям до начала месяца" : "доступной скользящей истории"}. Значения пересчитываются при изменении цели и вводных.</p>
        <h3>Сырьё и производство</h3>
        <p>Для сценария прибыли предполагается сохранение структуры спроса. Потребность учитывает подтверждённые техкарты и исторические составы, предзаказы, текущие остатки, резервы и целевой запас. Закупки по новым картам выпуска включают сырьё в размере целых партий. Сценарий изменяет расчёт потребности. Выручка, продажи и остатки остаются фактическими данными учёта.</p>
      </div>
      <div>
        <h3>Экономические вводные</h3>
        <p>Целевая выручка покрывает постоянные расходы и желаемую прибыль за счёт доли, остающейся после себестоимости и переменных расходов. Для текущего результата постоянные расходы распределены на истекшую часть календарного месяца.</p>
        {economics ? <dl className={styles.assumptionRows}>
          <div><dt>Постоянные расходы в месяц</dt><dd>{money(model.fixedExpenses)}</dd></div>
          <div><dt>Аренда</dt><dd>{money(economics.expenses.rent)}</dd></div>
          <div><dt>Фонд оплаты труда</dt><dd>{money(economics.expenses.payroll)}</dd></div>
          <div><dt>Коммунальные, маркетинг, прочие</dt><dd>{money(economics.expenses.utilities + economics.expenses.marketing + economics.expenses.other)}</dd></div>
          <div><dt>Себестоимость без истории (оценка)</dt><dd>{percent(economics.foodCostPercent)}</dd></div>
          <div><dt>Эквайринг кассы и сайта</dt><dd>{percent(economics.acquiringPercent)}</dd></div>
          <div><dt>Налог и переменные расходы</dt><dd>{percent(economics.taxPercent + economics.miscPercent)}</dd></div>
          <div><dt>Роялти основной точки</dt><dd>0%</dd></div>
          <div><dt>Доля выручки после переменных расходов в оставшиеся дни</dt><dd>{percent(model.remainingMargin === null ? null : model.remainingMargin * 100)}</dd></div>
        </dl> : <p>Для расчёта операционного результата нужно заполнить экономические вводные.</p>}
        <Link className={styles.inlineLink} href="/admin/economics">Настроить экономику <ArrowRight size={15} aria-hidden="true"/></Link>
      </div>
    </div>
  </details>;
}

export function ForecastWorkspace({ data, planning }: { data: ForecastData; planning: PlanningDataset | null }) {
  const [draft, setDraft] = useState(() => formatEconomicsDraft(String(data.savedGoal ?? DEFAULT_PROFIT_SCENARIO)));
  const [selectedDate, setSelectedDate] = useState(data.today);
  const [saveState, saveAction, pending] = useActionState(saveForecastGoalAction, initialGoalState);
  const target = parseForecastTarget(draft);
  const model = useMemo(() => calculateForecast(data, target), [data, target]);
  const actionHasLatestGoal = saveState.updatedAt !== null && (data.goalUpdatedAt === null || saveState.updatedAt >= data.goalUpdatedAt);
  const goal = actionHasLatestGoal ? saveState.target : data.savedGoal;
  const saved = goal !== null && target === goal;
  const asOf = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" }).format(new Date(data.updatedAt));
  const gap = model.goalGap;
  const coverage = model.historicalCostCoverage === null ? null : model.historicalCostCoverage * 100;
  const estimatedCoverage = model.estimatedCostCoverage === null ? null : model.estimatedCostCoverage * 100;
  return <div className={styles.workspace}>
    <section className={`${styles.panel} ${styles.goalPanel}`} aria-labelledby="forecast-goal-title">
      <header className={styles.sectionHeader}><div><h2 id="forecast-goal-title">Цель месяца</h2><p>{capitalize(monthFormatter.format(asDate(data.monthStart)))} · Все точки и каналы</p></div><div className={styles.goalRefresh}><span className={styles.caption}><Clock3 size={14} aria-hidden="true"/> Факт на {shortDate(data.today)}, {asOf} МСК</span><AnalyticsRefreshButton/></div></header>
      <div className={styles.goalGrid}>
        <div className={styles.goalInputArea}>
          <form action={saveAction}>
            <label htmlFor="forecast-target">Целевая операционная прибыль, ₽</label>
            <input type="hidden" name="month" value={data.monthStart}/>
            <div className={styles.inputGroup}>
              <input id="forecast-target" name="targetProfit" type="text" inputMode="decimal" value={draft} aria-invalid={target === null}
                aria-describedby="forecast-goal-help" onChange={(event) => setDraft(event.target.value)} onBlur={() => { if (target !== null) setDraft(formatEconomicsDraft(String(target))); }} />
              {data.canSaveGoal ? <button className={styles.primaryButton} disabled={target === null || pending || saved} type="submit">{pending ? "Сохраняем…" : saved ? <><Check size={16} aria-hidden="true"/> Сохранено</> : "Сохранить цель"}</button> : null}
            </div>
            <p id="forecast-goal-help" className={target === null ? styles.negative : styles.note}>
              {target === null ? "Введите сумму от 0 до 10 млрд ₽." : saved ? "Сохранённая цель текущего месяца." : goal !== null ? `Сохранённая цель ${money(goal)}. Сейчас показан черновой сценарий.` : "Черновой сценарий. Сумму можно изменить."}
            </p>
            {!data.canSaveGoal ? <p className={styles.note}>{data.goalStorageAvailable ? "В этом режиме доступен расчёт сценария без сохранения цели." : "Хранилище целей пока недоступно. Расчёт сценария работает."}</p> : null}
            {saveState.status !== "idle" && (saveState.status === "error" || saveState.target === target) ? <p role="status" className={saveState.status === "error" ? styles.negative : styles.positive}>{saveState.message}</p> : null}
          </form>
          <dl className={styles.goalInputs}>
            <div><dt>Исходная цель по выручке</dt><dd>{money(model.goalRevenue)}</dd></div>
            <div><dt>Требуется выручки с текущего момента</dt><dd>{money(model.requiredRemainingRevenue)}</dd></div>
            <div><dt>Темп к цели относительно прогноза</dt><dd>{model.requiredUpliftPercent === null ? "—" : `${model.requiredUpliftPercent > 0 ? "+" : ""}${percent(model.requiredUpliftPercent)}`}</dd></div>
          </dl>
        </div>
        <div className={styles.goalResult}>
          <span>Прогноз операционной прибыли</span>
          <strong className={model.projectedProfit !== null && model.projectedProfit < 0 ? styles.negative : undefined}>{money(model.projectedProfit)}</strong>
          <div className={styles.profitMessage}>
            {gap === null ? "Недостаточно данных для расчёта результата" : gap > 0 ? <span className={styles.negative}>До цели не хватает {money(gap)}</span> : <span className={styles.positive}>{gap === 0 ? "Цель достигается" : `Выше цели на ${money(-gap)}`}</span>}
          </div>
          <dl>
            <div><dt>Прогноз выручки к концу месяца</dt><dd>{money(model.projectedRevenue)}</dd></div>
            <div><dt>Оценка результата на сегодня</dt><dd>{money(model.actualOperatingResult)}</dd></div>
            <div><dt>Осталось дней, включая сегодня</dt><dd>{units(model.remainingDays)}</dd></div>
          </dl>
        </div>
      </div>
      {!data.economics ? <Notice><strong>Добавьте экономические вводные.</strong><p>Продажи и история доступны, но цель в прибыли пока рассчитать нельзя. <Link className={styles.inlineLink} href="/admin/economics">Открыть экономику</Link></p></Notice> : null}
      {data.economics && !model.historyAvailable ? <Notice><strong>Недостаточно истории для прогноза.</strong><p>После появления завершённых продаж здесь будет рассчитана скорость достижения цели.</p></Notice> : null}
      {model.historyAvailable && model.activeHistoryDays < 14 ? <Notice tone="info">За последние {model.historyDays} дней продажи были лишь в {model.activeHistoryDays}. Прогноз учитывает дни без продаж, поэтому его точность ограничена.</Notice> : null}
      {model.historyAvailable && model.remainingMargin !== null && model.remainingMargin <= 0 ? <Notice><strong>Продажи по текущей структуре не дают положительного вклада в прибыль.</strong><p>Проверьте себестоимость, цены и экономические вводные.</p></Notice> : null}
      {model.requiredRemainingRevenue !== null && !model.goalDistributable ? <Notice>Оставшиеся дни не имеют подтверждённого базового спроса для распределения цели.</Notice> : null}
      {model.historyAvailable && model.requiredUpliftPercent !== null && model.requiredUpliftPercent > 100 ? <Notice><strong>Цель требует более чем двукратного роста продаж.</strong><p>Рассчитанный темп — сценарий при неизменной структуре спроса. Проверьте, сможет ли команда принять этот объём.</p></Notice> : null}
      {coverage !== null && coverage < 99.9 ? <p className={styles.costNote}><Wallet size={16} aria-hidden="true"/><span>Себестоимость по истории: {percent(coverage)} выручки со снимками затрат, {percent(estimatedCoverage)} по расчётной стоимости, остальное — по проценту из экономики. Операционный результат является оценкой.</span></p> : <p className={styles.note}>Операционный результат использует себестоимость продаж и вводные раздела «Экономика».</p>}
    </section>
    <MonthlyPlan model={model} selectedDate={selectedDate} onSelect={setSelectedDate}/>
    <ForecastScenarioPanel model={model}/>
    <PlanningPreview planning={planning} model={model}/>
    <Assumptions data={data} model={model}/>
  </div>;
}
