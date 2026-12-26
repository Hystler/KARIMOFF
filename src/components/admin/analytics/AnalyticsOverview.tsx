import { Wallet, ChartPie, ShoppingBag, Ticket, Layers3, ChevronDown, type LucideIcon, ArrowDownRight, ArrowUpRight, Minus, ReceiptText } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SortBody, SortHeader, TableSort } from "@/components/admin/TableSort";
import type { FulfillmentRow } from "@/lib/analytics/fulfillment-overview";
import { channelColors, getChannelLabel } from "@/lib/analytics/channels";
import { analyticsFiltersToParams } from "@/lib/analytics/filters";
import { getPaymentMethodLabel } from "@/lib/analytics/metrics";
import { formatHours, formatOperatingInterval, withinHours } from "@/lib/analytics/operating-hours";
import type {
  AnalyticsBreakdownRow,
  AnalyticsDashboard,
  AnalyticsFilters,
  AnalyticsMetric,
  KpiValue
} from "@/lib/analytics/types";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { AnalyticsTrendChart } from "./AnalyticsTrendChart";
import { AnalyticsBasketSummary, AnalyticsIntelligenceHub } from "./AnalyticsIntelligenceHub";
import styles from "./AnalyticsOverview.module.css";
import { AnalyticsFullscreenButton } from "./AnalyticsFullscreenButton";
import { delta, tone } from "./ReportUI";
import { ChannelMix } from "./ChannelMix";
import { addCalendarDays, addCalendarMonths, getDateKey, getZonedParts } from "@/lib/analytics/periods";

const metricTabs: Array<[AnalyticsMetric, string]> = [
  ["revenue", "Выручка"],
  ["sales", "Продажи"],
  ["average_check", "Средний чек"],
  ["items", "Товары"],
  ["refunds", "Возвраты"]
];

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
function analyticsHref(filters: AnalyticsFilters, patch: Record<string, string | null>) {
  const params = analyticsFiltersToParams(filters);
  for (const [key, value] of Object.entries(patch)) {
    if (!value) params.delete(key);
    else params.set(key, value);
  }
  return `/admin/analytics?${params.toString()}`;
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return "Недостаточно данных";
  if (seconds < 60) return `${formatNumber(seconds, 0)} сек`;
  if (seconds < 3600) return `${formatNumber(seconds / 60, 1)} мин`;
  return `${formatNumber(seconds / 3600, 1)} ч`;
}

function Delta({ value, inverse = false }: { value: KpiValue; inverse?: boolean }) {
  const positive = value.delta.direction === "up" || value.delta.direction === "new";
  const negative = value.delta.direction === "down";
  const className = positive ? (inverse ? "is-negative" : "is-positive") : negative ? (inverse ? "is-positive" : "is-negative") : "is-neutral";
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;
  const text = value.delta.percent === null
    ? value.delta.direction === "new" ? "Нет продаж в прошлом периоде" : value.delta.direction === "unavailable" ? "Нет данных" : "Без изменений"
    : `${value.delta.percent > 0 ? "+" : ""}${formatPercent(value.delta.percent)}`;
  return <span className={`analytics-kpi-delta ${className}`}><Icon size={14} />{text}</span>;
}

function KpiCard({
  label,
  icon: Icon,
  value,
  format,
  inverse = false,
  hint,
  available = true,
  comparison = true
}: {
  label: string;
  icon?: LucideIcon;
  value: KpiValue;
  format: (value: number) => string;
  inverse?: boolean;
  hint?: string;
  available?: boolean;
  comparison?: boolean;
}) {
  return (
    <article className="analytics-kpi-card">
      <div>
        <span>{Icon && <Icon size={17} strokeWidth={1.8} aria-hidden/>}{label}</span>
        <div className="analytics-kpi-value"><strong>{available ? format(value.current) : "Нет данных"}</strong></div>
        {hint ? <small className="analytics-kpi-hint">{hint}</small> : null}
      </div>
      {available && comparison ? (
        <div className="analytics-kpi-meta">
          <Delta value={value} inverse={inverse} />
          <span>было {format(value.previous)}</span>
        </div>
      ) : null}
    </article>
  );
}

export function AnalyticsOverview({ dashboard, fulfillment, delivery }: { dashboard: AnalyticsDashboard; fulfillment: FulfillmentRow[] | null; delivery?: ReactNode }) {
  const metricLabel = metricTabs.find(([value]) => value === dashboard.filters.metric)?.[1] ?? "Выручка";
  const now = new Date();
  const today = getDateKey(now, dashboard.range.timezone);
  const hour = getZonedParts(now, dashboard.range.timezone).hour;
  const incompleteFrom = dashboard.range.toDateKeyExclusive > today ? dashboard.timeline.findIndex(({key})=>{
    if(dashboard.granularity==="hour") return key >= today + "T" + String(hour).padStart(2,"0");
    if(dashboard.granularity==="week") return addCalendarDays(key,7)>today;
    if(dashboard.granularity==="month") return addCalendarMonths(key,1)>today;
    return key >= today;
  }) : -1;
  const maxHeat = Math.max(
    1,
    ...dashboard.heatmap.map((cell) => Math.abs(
      dashboard.filters.heatmapMetric === "sales" ? cell.sales : dashboard.filters.heatmapMetric === "items" ? cell.items : cell.revenue
    ))
  );
  const kpis = dashboard.kpis;
  const bridge = dashboard.intelligence.revenueBridge;
  const drivers: [string, number][] = [
    ["Число продаж", bridge.receiptEffect], ["Средний чек", bridge.ticketEffect], ["Возвраты", bridge.refundChange]
  ];
  const remainder = bridge.current - bridge.previous - drivers.reduce((sum, [, value]) => sum + value, 0);
  if (Math.abs(remainder) >= 0.01) drivers.push(["Прочее", remainder]);
  const costSource = dashboard.filters.foodCostBasis === "current"
    ? "Текущие цены ингредиентов"
    : kpis.estimatedCostTurnover
      ? `Часть цен оценочная. Оборот по этим позициям — ${formatRub(kpis.estimatedCostTurnover, 2)}`
      : "Цены зафиксированы на дату продажи";
  const maxWeekday = Math.max(1, ...dashboard.weekdays.map((row) => row.revenue));

  return (
    <div className="contents [&_[id]]:scroll-mt-20">
      <section className={styles.totals} aria-label="Основные показатели">
        <KpiCard icon={Wallet} label="Выручка" value={dashboard.kpis.revenue} format={(value) => formatRub(value)} />
        <KpiCard icon={ChartPie} label="Валовая прибыль блюд" value={kpis.grossProfit} format={formatRub}
          available={kpis.grossProfitAvailable} comparison={kpis.previousProfitAvailable}
          hint={!kpis.grossProfitAvailable ? "Проверьте техкарты и цены" : undefined} />
        <KpiCard icon={ShoppingBag} label="Завершённые продажи" value={kpis.sales} format={formatNumber} />
        <KpiCard icon={Ticket} label={dashboard.itemFiltered ? "Выручка выбора на чек" : "Средний чек"} value={kpis.averageCheck} format={formatRub} />
      </section>
      <div className={styles.chartPair}>
      <section className="analytics-panel analytics-main-chart analytics-expanded-panel" id="main-analytics-chart">
        <header className="analytics-panel-heading">
          <div>
            <h2>{metricLabel}</h2>
            <span>{dashboard.range.label} · МСК</span>
          </div>
          <div className="analytics-chart-actions">
            <nav aria-label="Метрика графика">
              {metricTabs.map(([value, label]) => (
                <Link key={value} href={analyticsHref(dashboard.filters, { metric: value })} className={dashboard.filters.metric === value ? "is-active" : ""} aria-current={dashboard.filters.metric === value ? "true" : undefined} scroll={false}>{label}</Link>
              ))}
            </nav>
            <Link
              href={analyticsHref(dashboard.filters, { breakdown: dashboard.filters.breakdown ? null : "channels" })}
              className={`analytics-breakdown-toggle ${dashboard.filters.breakdown ? "is-active" : ""}`}
              scroll={false}
            >
              <Layers3 size={15} /> По каналам
            </Link>
            <AnalyticsFullscreenButton targetId="main-analytics-chart" />
          </div>
        </header>
        <AnalyticsTrendChart incompleteFrom={incompleteFrom<0?undefined:incompleteFrom} data={dashboard.timeline} metric={dashboard.filters.metric} breakdown={dashboard.filters.breakdown} />
        <div className="analytics-chart-legend">
          {!dashboard.filters.breakdown ? (
            <><span><i className={styles.currentLine} />Текущий период</span>{dashboard.timeline.some(point=>point.previousValue!==null) && <span><i className={styles.previousLine} />{dashboard.comparisonRange.label}</span>}</>
          ) : dashboard.revenueMix.map((row) => (
            <span key={row.channel}><i style={{ background: channelColors[row.channel] }} />{getChannelLabel(row.channel)}</span>
          ))}
        </div>
      </section>

      <ChannelMix rows={dashboard.revenueMix}/>
      </div>
      {(kpis.grossProfitAvailable || (kpis.sales.previous>0 && kpis.sales.current>0)) && <details className={styles.explanation}>
        <summary>
          <span>Как изменились показатели</span>
          {kpis.sales.previous>0 && kpis.sales.current>0 && <span>Выручка <b data-tone={tone(bridge.current-bridge.previous)}>{delta(bridge.current-bridge.previous)}</b></span>}
          {kpis.grossProfitAvailable && kpis.grossMarginPercent!=null && <span>Маржа блюд <b>{formatPercent(kpis.grossMarginPercent)}</b></span>}
          <ChevronDown size={17}/>
        </summary>
        {kpis.sales.previous>0 && kpis.sales.current>0 && <div className="analytics-drivers">
          <strong>Вклад в изменение выручки</strong>
          {drivers.map(([label, amount])=><span key={label}>{label} <b data-tone={tone(amount)}>{delta(amount)}</b></span>)}
        </div>}
        {kpis.grossProfitAvailable && <p className="analytics-cost-source">Себестоимость блюд — {formatRub(kpis.foodCost.current)}. Покрытие расчёта — {formatPercent(kpis.foodCostCoveragePercent)}. {costSource}.</p>}
      </details>}
      <section className="analytics-panel analytics-expanded-panel" id="heatmap">
        <header className="analytics-panel-heading">
          <div><h2>Продажи по дням и часам</h2><span>{formatHours(dashboard.operatingHours)} · МСК</span>
            {dashboard.hasOutsideSales && <span>Чеки вне графика учтены в итогах и на графике выручки.</span>}</div>
          <div className="analytics-heading-tools">
            <nav className="analytics-mini-tabs" aria-label="Метрика тепловой карты">
              <Link href={analyticsHref(dashboard.filters, { heatmap: null })} className={dashboard.filters.heatmapMetric === "revenue" ? "is-active" : ""} scroll={false}>Выручка</Link>
              <Link href={analyticsHref(dashboard.filters, { heatmap: "sales" })} className={dashboard.filters.heatmapMetric === "sales" ? "is-active" : ""} scroll={false}>Продажи</Link>
              <Link href={analyticsHref(dashboard.filters, { heatmap: "items" })} className={dashboard.filters.heatmapMetric === "items" ? "is-active" : ""} scroll={false}>Товары</Link>
            </nav>
            <AnalyticsFullscreenButton targetId="heatmap" />
          </div>
        </header>
        <div className={styles.heatKey}>
          <span>Меньше</span>{[6,28,50,72,94].map(p=><i key={p} style={{background:`color-mix(in srgb,var(--analytics-ink) ${p}%,var(--admin-surface))`}}/>)}<span>Больше</span>
          {dashboard.filters.heatmapMetric==="revenue" && dashboard.heatmap.some(cell=>cell.revenue<0) && <span>Красным отмечена отрицательная выручка</span>}
        </div>
        <div className="analytics-heatmap-scroll">
          <div className="analytics-heatmap" style={{ gridTemplateColumns: `34px repeat(${dashboard.operatingHours.length}, minmax(52px, 1fr))` }} role="grid" aria-label="Продажи по дням недели и рабочим интервалам">
            <span />
            {dashboard.operatingHours.map(hour => <span key={hour} className="analytics-heatmap-hour">{hour}–{hour + 1}</span>)}
            {Array.from({ length: 7 }, (_, index) => index + 1).map((weekday) => (
              <div className="contents" key={weekday}>
                <strong>{weekdays[weekday - 1]}</strong>
                {dashboard.operatingHours.map(hour => {
                  const cell = dashboard.heatmap.find((item) => item.weekday === weekday && item.hour === hour);
                  const value = dashboard.filters.heatmapMetric === "sales"
                    ? cell?.sales ?? 0
                    : dashboard.filters.heatmapMetric === "items"
                      ? cell?.items ?? 0
                      : cell?.revenue ?? 0;
                  const intensity = Math.abs(value) / maxHeat;
                  const label = dashboard.filters.heatmapMetric === "revenue"
                    ? formatRub(value)
                    : `${formatNumber(value, dashboard.filters.heatmapMetric === "items" ? 2 : 0)} ${dashboard.filters.heatmapMetric === "items" ? "товаров" : "продаж"}`;
                  const color = value < 0 ? "var(--admin-danger-text)" : "var(--analytics-ink)";
                  const included = (!dashboard.filters.weekdays.length || dashboard.filters.weekdays.includes(weekday)) &&
                    withinHours(hour, dashboard.filters.hourFrom, dashboard.filters.hourTo);
                  const cellLabel = `${weekdays[weekday - 1]}, ${formatOperatingInterval(hour)} — ${included ? label : "вне выбранного среза"}`;
                  return <span key={hour} role="gridcell" tabIndex={included ? 0 : undefined} aria-label={cellLabel} title={cellLabel}
                    className={included ? undefined : styles.excludedInterval} style={included ? { backgroundColor: `color-mix(in srgb, ${color} ${6+intensity*88}%, var(--admin-surface))` } : undefined}>
                    {included && <span className={styles.heatValue}>{label}</span>}
                  </span>;
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="analytics-panel" id="weekday-sales">
        <header className="analytics-panel-heading compact">
          <div><h2>Продажи по дням недели</h2></div>
        </header>
        <div className="analytics-weekdays">
          {dashboard.weekdays.map((row) => {
            const included = !dashboard.filters.weekdays.length || dashboard.filters.weekdays.includes(row.weekday);
            return <article key={row.weekday}>
              <div><strong>{weekdays[row.weekday - 1]}</strong><span>{included ? `${formatNumber(row.sales)} продаж` : "Вне среза"}</span></div>
              <div className="analytics-weekday-bar"><span style={{ width: `${(Math.max(0, row.revenue) / maxWeekday) * 100}%` }} /></div>
              <strong>{included ? formatRub(row.revenue) : "—"}</strong>
              <small>Средний {included ? formatRub(row.averageCheck) : "—"}</small>
            </article>
          })}
        </div>
      </section>

      <details className="analytics-overview-details">
        <summary>Заказы в день, товары, возвраты, скидки и гости</summary>
        <div className="analytics-kpi-grid">
        <KpiCard label="Среднее заказов в день" value={dashboard.kpis.averageOrdersPerDay} format={(value) => formatNumber(value, 1)} hint="Завершённые продажи / календарные дни" />
        <KpiCard label="Среднее чеков в день" value={dashboard.kpis.averageReceiptsPerDay} format={(value) => formatNumber(value, 1)} hint="Только фискальные чеки кассы" />
        <KpiCard label="Продано товаров" value={dashboard.kpis.items} format={(value) => formatNumber(value, 2)} />
        <KpiCard label="Возвраты" value={dashboard.kpis.refunds} format={(value) => formatRub(value)} inverse />
        {dashboard.kpis.discountsAvailable ? <KpiCard label="Скидки" value={dashboard.kpis.discounts} format={(value) => formatRub(value)} inverse /> : null}
        {dashboard.kpis.customersAvailable ? <KpiCard label="Известные клиенты" value={dashboard.kpis.customers} format={(value) => formatNumber(value)} /> : null}
        </div>
      </details>

      <div className="analytics-two-column">
        <FulfillmentOverview rows={fulfillment} />
        <section className="analytics-panel" id="channels">
          <header className="analytics-panel-heading compact">
            <div><h2>Структура выручки по каналам</h2></div>
          </header>
          {dashboard.revenueMix.length ? (
            <>
              <div className="analytics-mix-bar" aria-label="Доли каналов">
                {dashboard.revenueMix.map((row) => <span key={row.channel} style={{ width: `${row.share}%`, background: channelColors[row.channel] }} />)}
              </div>
              <div className="analytics-mix-list">
                {dashboard.revenueMix.map((row) => (
                  <div key={row.channel}>
                    <i style={{ background: channelColors[row.channel] }} />
                    <span><strong>{getChannelLabel(row.channel)}</strong><small>{formatNumber(row.sales)} продаж</small></span>
                    <strong>{formatRub(row.revenue)}</strong>
                    <em>{formatPercent(row.share)}</em>
                  </div>
                ))}
              </div>
            </>
          ) : <EmptyState text="За период нет выручки для распределения." />}
        </section>
      </div>

      <div className="analytics-two-column">
        <section className="analytics-panel" id="payments">
          <header className="analytics-panel-heading compact">
            <div><h2>Способы оплаты</h2></div>
          </header>
          {dashboard.itemFiltered ? <p className="analytics-panel-note">Оплата показана по полным чекам, содержащим выбранные позиции: внутри смешанного чека платёж нельзя достоверно разделить по категории.</p> : null}
          <CompactBreakdown label="Найти способ оплаты" rows={dashboard.payments.map((row) => ({ ...row, name: getPaymentMethodLabel(row.method) }))} />
        </section>
        <section className="analytics-panel" id="payment-operations">
          <header className="analytics-panel-heading compact">
            <div><h2>Платёжная воронка YooKassa</h2></div>
          </header>
          <div className="analytics-breakdown-list">
            <OperationalRow label="Создано попыток" value={formatNumber(dashboard.paymentOperations.attempts)} />
            <OperationalRow label="Оплачено" value={formatNumber(dashboard.paymentOperations.succeeded)} />
            <OperationalRow label="Ожидает" value={formatNumber(dashboard.paymentOperations.pending)} />
            <OperationalRow label="Отменено" value={formatNumber(dashboard.paymentOperations.canceled)} />
            <OperationalRow label="Успешность" value={dashboard.paymentOperations.successRate === null ? "Нет данных" : formatPercent(dashboard.paymentOperations.successRate)} />
            <OperationalRow label="Возвраты" value={`${formatNumber(dashboard.paymentOperations.refunds)} · ${formatRub(dashboard.paymentOperations.refundAmount)}`} />
            <OperationalRow label="Частичные возвраты" value={formatNumber(dashboard.paymentOperations.partialRefunds)} />
            <OperationalRow label="До подтверждения оплаты" value={formatDuration(dashboard.paymentOperations.averagePendingToPaidSeconds)} />
            <OperationalRow label="От оплаты до выдачи" value={formatDuration(dashboard.paymentOperations.averagePaidToHandedOutSeconds)} />
          </div>
        </section>
      </div>

      <AnalyticsIntelligenceHub dashboard={dashboard} />

      <section className="analytics-panel" id="products">
        <header className="analytics-panel-heading">
          <div><h2>Товары</h2><span>Цена продажи из чека. {costSource}.</span></div>
          <nav className="analytics-mini-tabs" aria-label="Рейтинг товаров">
            {[["revenue", "По выручке"], ["quantity", "По количеству"], ["growth", "Рост"], ["decline", "Падение"]].map(([value, label]) => (
              <Link key={value} href={analyticsHref(dashboard.filters, { ranking: value === "revenue" ? null : value })} className={dashboard.filters.productRanking === value ? "is-active" : ""} scroll={false}>{label}</Link>
            ))}
          </nav>
        </header>
        {dashboard.products.length ? (
          <TableSort key={dashboard.filters.productRanking} searchLabel="Поиск в рейтинге товаров">
          <div className={`${styles.tableScroll} ${styles.productScroll}`} role="region" aria-label="Рейтинг товаров" tabIndex={0}>
            <table className={`analytics-table ${styles.productTable}`}>
              <colgroup>{Array.from({ length: 10 }, (_, index) => <col key={index}/>)}</colgroup>
              <thead><tr><SortHeader column="name">Товар</SortHeader><SortHeader column="channel">Канал</SortHeader><SortHeader column="quantity" defaultDirection="desc">Продано</SortHeader><SortHeader column="revenue" defaultDirection="desc">Выручка</SortHeader><SortHeader column="foodCost" defaultDirection="desc">Себестоимость</SortHeader><SortHeader column="grossProfit" defaultDirection="desc">Валовая прибыль</SortHeader><SortHeader column="margin" defaultDirection="desc">Маржа</SortHeader><SortHeader column="averagePrice" defaultDirection="desc">Средняя цена</SortHeader><SortHeader column="share" defaultDirection="desc">Доля</SortHeader><SortHeader column="delta" defaultDirection="desc">Динамика</SortHeader></tr></thead>
              <SortBody emptyColSpan={10} rows={dashboard.products.map((product) => {
                const channel = product.channel === "multiple" ? "Несколько" : getChannelLabel(product.channel);
                return { key: product.key,
                  values: { name: product.name, channel, quantity: product.quantity, revenue: product.revenue, foodCost: product.foodCost, grossProfit: product.grossProfit, margin: product.grossMarginPercent, averagePrice: product.averagePrice, share: product.share, delta: product.delta.percent },
                  searchText: [product.name, product.category, channel, formatNumber(product.quantity, 2), formatRub(product.revenue), formatRub(product.foodCost), formatRub(product.grossProfit), formatPercent(product.grossMarginPercent), formatRub(product.averagePrice), formatPercent(product.share), formatPercent(product.delta.percent), product.mappingStatus === "unmapped" ? "Не сопоставлено" : "", product.foodCostEstimated ? "Оценка" : ""].join(" "),
                  content: <tr>
                  <td><strong>{product.name}</strong><span>{product.category ?? "Категория не указана"}</span>{product.mappingStatus === "unmapped" ? <em>Не сопоставлено</em> : null}</td>
                  <td>{channel}</td>
                  <td>{formatNumber(product.quantity, 2)}</td>
                  <td><strong>{formatRub(product.revenue)}</strong></td>
                  <td>{product.foodCost === null ? "Нет данных" : formatRub(product.foodCost)}{product.foodCostEstimated && <span>Оценка</span>}</td>
                  <td><strong>{product.grossProfit === null ? "Нет данных" : formatRub(product.grossProfit)}</strong></td>
                  <td>{product.grossMarginPercent === null ? "Нет данных" : formatPercent(product.grossMarginPercent)}</td>
                  <td>{formatRub(product.averagePrice)}</td>
                  <td>{formatPercent(product.share)}</td>
                  <td><div className={styles.productDelta}><Delta value={{ current: product.revenue, previous: product.previousRevenue, delta: product.delta, sparkline: [] }} /></div></td>
                </tr>
                };
              })}/>
            </table>
          </div>
          </TableSort>
        ) : <EmptyState text="В выбранном периоде нет товарных позиций." />}
      </section>

      <div className="analytics-two-column" id="locations">
        <section className="analytics-panel"><header className="analytics-panel-heading compact"><div><h2>По точкам</h2></div></header><CompactBreakdown label="Найти точку" rows={dashboard.locations} /></section>
        <section className="analytics-panel"><header className="analytics-panel-heading compact"><div><h2>По кассам</h2></div></header><CompactBreakdown label="Найти кассу" rows={dashboard.terminals} /></section>
      </div>

      <div className="analytics-two-column" id="employees">
        <section className="analytics-panel"><header className="analytics-panel-heading compact"><div><h2>Продажи по сотрудникам</h2></div></header><CompactBreakdown label="Найти сотрудника" rows={dashboard.employees} showItems /></section>
        <section className="analytics-panel"><header className="analytics-panel-heading compact"><div><h2>Структура ассортимента</h2></div></header><CompactBreakdown label="Найти категорию" rows={dashboard.categories} /></section>
      </div>
      <section className="analytics-panel" id="fiscal-receipts">
          <header className="analytics-panel-heading compact">
            <div><h2>Фискальные чеки YooKassa</h2></div>
          </header>
          <p className="analytics-panel-note">Технические статусы чеков не увеличивают выручку и не являются отдельными продажами.</p>
          <div className="analytics-breakdown-list">
            <OperationalRow label="Чеки предоплаты" value={formatNumber(dashboard.fiscalOperations.prepaymentRegistered)} />
            <OperationalRow label="Чеки выдачи" value={formatNumber(dashboard.fiscalOperations.closingRegistered)} />
            <OperationalRow label="Ожидают регистрации" value={formatNumber(dashboard.fiscalOperations.pending)} />
            <OperationalRow label="Ошибки" value={formatNumber(dashboard.fiscalOperations.errors)} />
            <OperationalRow label="Средняя регистрация" value={formatDuration(dashboard.fiscalOperations.averageRegistrationSeconds)} />
          </div>
        </section>
      {delivery}
      <AnalyticsBasketSummary dashboard={dashboard} />
    </div>
  );
}

function CompactBreakdown({ rows, label, showItems = false }: { rows: AnalyticsBreakdownRow[]; label: string; showItems?: boolean }) {
  if (!rows.length) return <EmptyState text="Для этого среза пока нет данных." />;
  return (
    <TableSort searchLabel={label}>
      <div className={`${styles.tableScroll} ${styles.compactScroll}`} tabIndex={0} role="region" aria-label={label}>
        <table className={`analytics-table ${styles.compactTable}`}>
          <thead><tr><SortHeader column="name">Название</SortHeader><SortHeader column="sales" defaultDirection="desc">Продажи</SortHeader><SortHeader column="averageCheck" defaultDirection="desc">Средний чек</SortHeader>{showItems && <SortHeader column="items" defaultDirection="desc">Поз./чек</SortHeader>}<SortHeader column="revenue" defaultDirection="desc">Выручка</SortHeader><SortHeader column="share" defaultDirection="desc">Доля</SortHeader></tr></thead>
          <SortBody emptyColSpan={showItems ? 6 : 5} rows={rows.map((row) => ({ key: row.id,
            values: { name: row.name, sales: row.sales, averageCheck: row.averageCheck, items: row.itemsPerCheck, revenue: row.revenue, share: row.share },
            searchText: [row.name, formatNumber(row.sales), formatRub(row.averageCheck), formatRub(row.revenue), formatPercent(row.share), showItems ? formatNumber(row.itemsPerCheck, 1) : ""].join(" "),
            content: <tr><td><strong>{row.name}</strong></td><td>{formatNumber(row.sales)}</td><td>{formatRub(row.averageCheck)}</td>{showItems && <td>{formatNumber(row.itemsPerCheck, 1)}</td>}<td><strong>{formatRub(row.revenue)}</strong></td><td>{formatPercent(row.share)}</td></tr>
          }))}/>
        </table>
      </div>
    </TableSort>
  );
}

function FulfillmentOverview({ rows }: { rows: FulfillmentRow[] | null }) {
  const total = rows?.reduce((sum, row) => sum + row.sales, 0) ?? 0;
  const labels = { delivery: "Доставка", pickup: "Самовывоз", unknown: "Способ выдачи не указан" };
  return <section className="analytics-panel" id="fulfillment">
    <header className="analytics-panel-heading compact"><div><h2>Структура выдачи</h2><span>Завершённые продажи по способу получения</span></div></header>
    {total > 0 ? <div className={styles.fulfillmentList}>
      {rows!.map((row) => <div key={row.method} className={styles.fulfillmentRow}>
        <strong>{labels[row.method]}</strong><span>{formatNumber(row.sales)} · {formatPercent(row.sales / total * 100)}</span><div className={styles.fulfillmentTrack}><i style={{ width: `${row.sales / total * 100}%` }}/></div>
      </div>)}
    </div> : <EmptyState text={rows === null ? "Не удалось загрузить способы выдачи." : "За выбранный период нет завершённых продаж."}/>}
  </section>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="analytics-section-empty"><ReceiptText size={21} /><span>{text}</span></div>;
}

function OperationalRow({ label, value }: { label: string; value: string }) {
  return <div><div><strong>{label}</strong></div><div><strong>{value}</strong></div></div>;
}
