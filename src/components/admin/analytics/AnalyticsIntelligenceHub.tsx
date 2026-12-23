import { ArrowRight, Download, Info, PackageSearch, ReceiptText, Sparkles } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { analyticsFiltersToParams } from "@/lib/analytics/filters";
import {
  formatOperatingInterval,
  OPERATING_INTERVALS,
  RESTAURANT_CLOSE_HOUR,
  RESTAURANT_OPEN_HOUR
} from "@/lib/analytics/operating-hours";
import type { AnalyticsDashboard, AnalyticsFilters, KpiValue } from "@/lib/analytics/types";
import { rankTreemapItems } from "@/lib/analytics/intelligence-math";
import { getAnalyticsCategoryPalette } from "@/lib/analytics/palette";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { AnalyticsFullscreenButton } from "./AnalyticsFullscreenButton";
import { SortBody, SortHeader, TableSort } from "@/components/admin/TableSort";
import styles from "./AnalyticsOverview.module.css";

const weekdayLabels = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

function categoryStyle(category: string) {
  const colors = getAnalyticsCategoryPalette(category);
  return { "--analytics-accent": colors.accent, "--analytics-soft": colors.soft } as CSSProperties;
}

function analyticsHref(filters: AnalyticsFilters, patch: Record<string, string | null>, path = "/admin/analytics") {
  const params = analyticsFiltersToParams(filters);
  for (const [key, value] of Object.entries(patch)) {
    if (key === "category") params.delete("category");
    if (value === null || value === "") params.delete(key);
    else params.set(key, value);
  }
  params.delete("page");
  return `${path}?${params.toString()}`;
}

function MiniSparkline({ values }: { values: number[] }) {
  const safe = values.length ? values : [0, 0];
  const minimum = Math.min(0, ...safe);
  const maximum = Math.max(1, ...safe);
  const span = maximum - minimum || 1;
  const points = safe.map((value, index) => `${(index / Math.max(1, safe.length - 1)) * 100},${30 - ((value - minimum) / span) * 27}`).join(" ");
  return <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><polyline points={points} /></svg>;
}

function DeltaText({ value }: { value: { percent: number | null; direction: string } }) {
  if (value.percent === null) return <span className="is-neutral">{value.direction === "new" ? "нет продаж в прошлом периоде" : value.direction === "unavailable" ? "нет данных" : "без изменений"}</span>;
  return (
    <span className={value.direction === "up" ? "is-positive" : value.direction === "down" ? "is-negative" : "is-neutral"}>
      {value.percent > 0 ? "+" : ""}{formatPercent(value.percent)}
    </span>
  );
}

export function AnalyticsIntelligenceHub({ dashboard }: { dashboard: AnalyticsDashboard }) {
  const intelligence = dashboard.intelligence;
  return (
    <>
      {intelligence.insights.length ? (
        <section className="analytics-insight-strip" aria-labelledby="analytics-insights-heading">
          <header>
            <Sparkles size={18} />
            <div><h2 id="analytics-insights-heading">Что изменилось</h2></div>
          </header>
          <div>
            {intelligence.insights.map((insight) => (
              <Link href={insight.href} key={insight.id} className={`is-${insight.tone}`} scroll={false}>
                <strong>{insight.title}</strong><span>{insight.detail}</span><ArrowRight size={16} />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="analytics-panel" id="category-intelligence">
        <header className="analytics-panel-heading">
          <div><h2>Категории</h2><span>Всего {intelligence.categoryCards.length} · Нажатие применяет категорию ко всему отчёту</span></div>
          <div className="analytics-heading-tools">
            {dashboard.itemFiltered ? <span className="analytics-context-badge">Позиционный срез</span> : null}
            <Link className="analytics-export-link" href={`/api/admin/analytics/report/export?report=categories&${analyticsFiltersToParams(dashboard.filters).toString()}`}><Download size={15} />CSV</Link>
          </div>
        </header>
        {intelligence.categoryCards.length ? (
          <div className="analytics-category-grid max-h-[620px] overflow-y-auto xl:max-h-[950px]" tabIndex={0} role="region" aria-label="Продажи по категориям">
            {intelligence.categoryCards.map((category) => {
              const content = <>
                <div><strong>{category.name}</strong><DeltaText value={category.delta} /></div>
                <b>{formatRub(category.revenue)}</b>
                <MiniSparkline values={category.sparkline} />
                <dl>
                  <div><dt>Продано</dt><dd>{formatNumber(category.quantity, 2)}</dd></div>
                  <div><dt>Чеков</dt><dd>{formatNumber(category.receipts)}</dd></div>
                  <div><dt>Ср. цена</dt><dd>{formatRub(category.averageItemPrice)}</dd></div>
                  <div><dt>Доля</dt><dd>{formatPercent(category.share)}</dd></div>
                </dl>
              </>;
              return category.id === "__unknown__" ?
                <article key={category.id} style={categoryStyle(category.name)}>{content}</article> :
                <Link key={category.id} prefetch={false} href={analyticsHref(dashboard.filters, { category: category.id, product: null })}
                  className={dashboard.filters.categories.includes(category.id) ? "is-active" : ""} style={categoryStyle(category.name)} scroll={false}>{content}</Link>;
            })}
          </div>
        ) : <AnalyticsEmpty text="Категории появятся после сопоставления товаров или продаж web-каталога." />}
      </section>

      {intelligence.productProfile ? <ProductProfile dashboard={dashboard} /> : null}

      <section className="analytics-panel analytics-expanded-panel" id="hourly-demand">
        <header className="analytics-panel-heading">
          <div><h2>Категории по рабочим интервалам</h2><span>11:00–21:00 · до пяти ведущих или выбранных категорий · Москва</span></div>
          <div className="analytics-heading-tools">
            <nav className="analytics-mini-tabs" aria-label="Метрика почасового спроса">
              <Link href={analyticsHref(dashboard.filters, { demand: null })} className={dashboard.filters.demandMetric === "revenue" ? "is-active" : ""} scroll={false}>Выручка</Link>
              <Link href={analyticsHref(dashboard.filters, { demand: "items" })} className={dashboard.filters.demandMetric === "items" ? "is-active" : ""} scroll={false}>Количество</Link>
            </nav>
            <AnalyticsFullscreenButton targetId="hourly-demand" />
          </div>
        </header>
        <HourlyDemandChart dashboard={dashboard} />
      </section>

      <div className="analytics-two-column analytics-intelligence-columns">
        <section className="analytics-panel" id="calendar-demand">
          <header className="analytics-panel-heading">
            <div><h2>Сильные и слабые дни</h2></div>
            <nav className="analytics-mini-tabs" aria-label="Метрика календаря">
              <Link href={analyticsHref(dashboard.filters, { calendar: null })} className={dashboard.filters.calendarMetric === "revenue" ? "is-active" : ""} scroll={false}>Выручка</Link>
              <Link href={analyticsHref(dashboard.filters, { calendar: "sales" })} className={dashboard.filters.calendarMetric === "sales" ? "is-active" : ""} scroll={false}>Чеки</Link>
              <Link href={analyticsHref(dashboard.filters, { calendar: "average_check" })} className={dashboard.filters.calendarMetric === "average_check" ? "is-active" : ""} scroll={false}>Средний чек</Link>
            </nav>
          </header>
          <CalendarHeatmap dashboard={dashboard} />
        </section>
        <section className="analytics-panel" id="dayparts">
          <header className="analytics-panel-heading compact">
            <div><h2>Спрос по рабочему времени</h2><span>Только интервалы работы точки · Москва</span></div>
          </header>
          <div className="analytics-dayparts">
            {intelligence.dayparts.map((part) => (
              <Link href={analyticsHref(dashboard.filters, { hourFrom: part.hours.split("–")[0].split(":")[0], hourTo: part.hours.split("–")[1].split(":")[0] })} key={part.key} scroll={false}>
                <div><strong>{part.label}</strong><span>{part.hours}</span></div>
                <strong>{formatRub(part.revenue)}</strong>
                <span>{formatNumber(part.receipts)} чеков · {formatNumber(part.quantity, 1)} позиций</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <section className="analytics-panel analytics-expanded-panel" id="sales-treemap">
        <header className="analytics-panel-heading">
          <div><h2>Карта продаж</h2><span>Размер — выбранная метрика, цвет — категория товара</span></div>
          <div className="analytics-heading-tools">
            <nav className="analytics-mini-tabs" aria-label="Метрика карты продаж">
              <Link href={analyticsHref(dashboard.filters, { treemap: null })} className={dashboard.filters.treemapMetric === "revenue" ? "is-active" : ""} scroll={false}>Выручка</Link>
              <Link href={analyticsHref(dashboard.filters, { treemap: "items" })} className={dashboard.filters.treemapMetric === "items" ? "is-active" : ""} scroll={false}>Количество</Link>
              <Link href={analyticsHref(dashboard.filters, { treemap: "gross_profit" })} className={dashboard.filters.treemapMetric === "gross_profit" ? "is-active" : ""} scroll={false}>Валовая прибыль</Link>
            </nav>
            <Link className="analytics-export-link" href={`/api/admin/analytics/report/export?report=products&${analyticsFiltersToParams(dashboard.filters).toString()}`}><Download size={15} />CSV</Link>
            <AnalyticsFullscreenButton targetId="sales-treemap" />
          </div>
        </header>
        <SalesTreemap dashboard={dashboard} />
      </section>

      <div className="analytics-two-column analytics-intelligence-columns">
        <section className="analytics-panel" id="average-ticket-decomposition">
          <header className="analytics-panel-heading compact">
            <div><p className="admin-eyebrow">Декомпозиция</p><h2>Из чего складывается чек</h2></div>
          </header>
          <div className="analytics-factor-grid">
            <Factor label="Позиций в чеке" value={intelligence.averageTicketFactors.itemsPerReceipt} format={(value) => formatNumber(value, 2)} />
            <span className="analytics-factor-sign">×</span>
            <Factor label="Средняя цена позиции" value={intelligence.averageTicketFactors.averageItemValue} format={formatRub} />
          </div>
          <p className="analytics-method-note"><Info size={14} />Рост среднего чека разделён на количество позиций и их среднюю стоимость, без причинных предположений.</p>
        </section>
        <section className="analytics-panel" id="revenue-decomposition">
          <header className="analytics-panel-heading compact">
            <div><p className="admin-eyebrow">Период к периоду</p><h2>Изменение выручки</h2></div>
          </header>
          <div className="analytics-bridge">
            <BridgeRow label="Предыдущая выручка" value={intelligence.revenueBridge.previous} />
            <BridgeRow label="Изменение числа чеков" value={intelligence.revenueBridge.receiptEffect} delta />
            <BridgeRow label="Изменение среднего чека" value={intelligence.revenueBridge.ticketEffect} delta />
            <BridgeRow label="Изменение возвратов" value={intelligence.revenueBridge.refundChange} delta />
            <BridgeRow label="Текущая выручка" value={intelligence.revenueBridge.current} strong />
          </div>
        </section>
      </div>

    </>
  );
}

function Factor({ label, value, format }: { label: string; value: KpiValue; format: (value: number) => string }) {
  return <article><span>{label}</span><strong>{format(value.current)}</strong><DeltaText value={value.delta} /><small>было {format(value.previous)}</small></article>;
}

function BridgeRow({ label, value, delta = false, strong = false }: { label: string; value: number; delta?: boolean; strong?: boolean }) {
  return <div className={strong ? "is-total" : ""}><span>{label}</span><strong className={delta ? value >= 0 ? "is-positive" : "is-negative" : ""}>{delta && value > 0 ? "+" : ""}{formatRub(value)}</strong></div>;
}

function ProductProfile({ dashboard }: { dashboard: AnalyticsDashboard }) {
  const profile = dashboard.intelligence.productProfile;
  if (!profile) return null;
  return (
    <section className="analytics-product-profile">
      <div><PackageSearch size={22} /><span>Профиль товара</span><h2>{profile.name}</h2><p>{profile.category ?? "Категория не сопоставлена"}</p></div>
      <dl>
        <div><dt>Выручка</dt><dd>{formatRub(profile.revenue)}</dd></div>
        <div><dt>Количество</dt><dd>{formatNumber(profile.quantity, 2)}</dd></div>
        <div><dt>Дней с продажами</dt><dd>{formatNumber(profile.daysSold)}</dd></div>
        <div><dt>В среднем в день</dt><dd>{formatNumber(profile.averageUnitsPerDay, 2)}</dd></div>
        <div><dt>Пиковый интервал</dt><dd>{profile.peakHour === null ? "Нет данных" : formatOperatingInterval(profile.peakHour)}</dd></div>
        <div><dt>Сильный день</dt><dd>{profile.strongestWeekday ? weekdayLabels[profile.strongestWeekday - 1] : "Нет данных"}</dd></div>
        <div><dt>Доля категории</dt><dd>{profile.categoryShare === null ? "Нет сопоставления" : formatPercent(profile.categoryShare)}</dd></div>
      </dl>
    </section>
  );
}

function HourlyDemandChart({ dashboard }: { dashboard: AnalyticsDashboard }) {
  const data = dashboard.intelligence.hourlyDemand;
  const categories = Object.keys(data[0]?.categories ?? {});
  if (!categories.length) return <AnalyticsEmpty text="Нет категорий для почасового сравнения." />;
  const metric = dashboard.filters.demandMetric;
  const { hourFrom, hourTo } = dashboard.filters;
  const visibleData = hourFrom !== null && hourTo !== null ? data.filter((point) => point.hour >= hourFrom && point.hour < hourTo) : data;
  const values = visibleData.flatMap((point) => categories.map((category) => metric === "items" ? point.categories[category]?.quantity ?? 0 : point.categories[category]?.revenue ?? 0));
  if (!values.some((value) => value !== 0)) return <AnalyticsEmpty text="В выбранных интервалах нет значений этой метрики."/>;
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const valueSpan = maximum - minimum || 1;
  const intervalSpan = RESTAURANT_CLOSE_HOUR - RESTAURANT_OPEN_HOUR - 1;
  const x = (hour: number) => 82 + ((hour - RESTAURANT_OPEN_HOUR) / intervalSpan) * 888;
  const y = (value: number) => 258 - ((value - minimum) / valueSpan) * 218;
  const axisFormat = new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 });
  return (
    <div className={`analytics-demand-chart ${styles.demandScroll}`} tabIndex={0}>
      <svg viewBox="0 0 1005 300" role="img" aria-label="Почасовой спрос по категориям">
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const value = minimum + valueSpan * ratio;
          return <g key={ratio}><line x1="82" x2="970" y1={y(value)} y2={y(value)} /><text x="72" y={y(value)+4} textAnchor="end">{axisFormat.format(value)}{metric === "revenue" ? " ₽" : ""}</text></g>;
        })}
        {categories.map((category) => {
          const colors = getAnalyticsCategoryPalette(category);
          const points = visibleData.map((point) => `${x(point.hour)},${y(metric === "items" ? point.categories[category]?.quantity ?? 0 : point.categories[category]?.revenue ?? 0)}`).join(" ");
          return <polyline key={category} points={points} style={{ stroke: colors.accent }} />;
        })}
        {OPERATING_INTERVALS.map(({ hour }) => <text x={x(hour)} y="286" textAnchor="middle" key={hour}>{formatOperatingInterval(hour)}</text>)}
        {categories.flatMap((category) => visibleData.map((point) => {
          const value = metric === "items" ? point.categories[category]?.quantity ?? 0 : point.categories[category]?.revenue ?? 0;
          if (!value) return null;
          const href = analyticsHref(dashboard.filters, { hourFrom: String(point.hour), hourTo: String(point.hour + 1), category }, "/admin/analytics/sales");
          const categoryPoint = point.categories[category];
          const title = `${category}, ${formatOperatingInterval(point.hour)}: выручка ${formatRub(categoryPoint?.revenue ?? 0)}, товаров ${formatNumber(categoryPoint?.quantity ?? 0, 2)}, чеков ${formatNumber(categoryPoint?.receipts ?? 0)}`;
          return <a href={href} key={`${category}:${point.hour}`} aria-label={title}><circle cx={x(point.hour)} cy={y(value)} r="5" style={{ fill: getAnalyticsCategoryPalette(category).accent }}><title>{title}</title></circle></a>;
        }))}
      </svg>
      <div className="analytics-demand-legend">{categories.map((category) => <span key={category}><i style={{ background: getAnalyticsCategoryPalette(category).accent }} />{category}</span>)}</div>
    </div>
  );
}

function CalendarHeatmap({ dashboard }: { dashboard: AnalyticsDashboard }) {
  const rows = dashboard.intelligence.calendar;
  if (!rows.length) return <AnalyticsEmpty text="В выбранном периоде нет дней с продажами." />;
  const metric = dashboard.filters.calendarMetric;
  const value = (row: (typeof rows)[number]) => metric === "sales" ? row.receipts : metric === "average_check" ? row.averageCheck : row.revenue;
  const maximum = Math.max(1, ...rows.map(value));
  const firstWeekday = (() => { const day = new Date(`${rows[0].date}T12:00:00Z`).getUTCDay(); return day === 0 ? 7 : day; })();
  return (
    <div className="analytics-calendar-wrap">
      <div className="analytics-calendar-head">{weekdayLabels.map((label) => <span key={label}>{label}</span>)}</div>
      <div className="analytics-calendar-grid">
        {Array.from({ length: firstWeekday - 1 }, (_, index) => <span key={`empty-${index}`} />)}
        {rows.map((row) => {
          const current = value(row);
          const weekday = (new Date(`${row.date}T12:00:00Z`).getUTCDay() + 6) % 7 + 1;
          const included = !dashboard.filters.weekdays.length || dashboard.filters.weekdays.includes(weekday);
          const label = included ? metric === "sales" ? `${formatNumber(current)} чеков` : formatRub(current) : "Вне среза";
          return (
            <Link
              key={row.date}
              href={analyticsHref(dashboard.filters, { period: "custom", from: row.date, to: row.date, weekday: null }, "/admin/analytics/sales")}
              style={{ background: included ? `rgba(112,66,211,${0.06 + (Math.max(0, current) / maximum) * 0.88})` : "var(--admin-surface)" }}
              title={included ? `${row.date}: выручка ${formatRub(row.revenue)}, чеков ${formatNumber(row.receipts)}, средний чек ${formatRub(row.averageCheck)}` : `${row.date}: вне выбранных дней недели. Открыть продажи за этот день.`}
            >
              <strong>{Number(row.date.slice(-2))}</strong><span>{label}</span>
            </Link>
          );
        })}
      </div>
      <div className="analytics-calendar-scale"><span>Меньше</span><i /><i /><i /><i /><span>Больше</span></div>
    </div>
  );
}

function SalesTreemap({ dashboard }: { dashboard: AnalyticsDashboard }) {
  const rows = dashboard.intelligence.treemap;
  if (!rows.length) return <AnalyticsEmpty text="Нет товарных данных для карты продаж." />;
  const metric = dashboard.filters.treemapMetric;
  const rankedRows = rankTreemapItems(rows, metric);
  const incompleteFoodCost = metric === "gross_profit" ? rows.filter((row) => !row.foodCostComplete).length : 0;
  if (!rankedRows.length) return <AnalyticsEmpty text={metric === "gross_profit" ? "Нет товаров с подтверждённой себестоимостью за период." : "Нет положительных товарных данных для карты продаж."} />;
  return (
    <>
      <div className="analytics-treemap">
        {rankedRows.map((row) => (
          <Link
            key={row.key}
            href={analyticsHref(dashboard.filters, { product: row.key })}
            style={{ ...categoryStyle(row.category ?? "Без категории"), flexBasis: `${Math.max(12, Math.min(42, row.metricShare * 2.1))}%` }}
            scroll={false}
          >
            <span>{row.category}</span><strong>{row.name}</strong><b>{metric === "items" ? formatNumber(row.metricValue, 2) : formatRub(row.metricValue)}</b><small>{formatPercent(row.metricShare)}{metric === "gross_profit" && row.foodCostEstimated ? " · Оценка" : ""}{row.mappingStatus === "unmapped" ? " · Не сопоставлено" : ""}</small>
          </Link>
        ))}
      </div>
      {incompleteFoodCost ? <p className="analytics-method-note">Не включено позиций без полной себестоимости: {formatNumber(incompleteFoodCost)}.</p> : null}
    </>
  );
}

export function AnalyticsBasketSummary({ dashboard }: { dashboard: AnalyticsDashboard }) {
  const { basketSizes, basketPairs } = dashboard.intelligence;
  const maxReceipts = Math.max(1, ...basketSizes.map((row) => row.receipts));
  return <div className={styles.basketGrid}>
    <section className="analytics-panel" id="basket-sizes">
      <header className="analytics-panel-heading compact"><div><h2>Сколько позиций покупают</h2></div></header>
      {basketSizes.length ? <div className={styles.basketSizes}>
        {basketSizes.map((row) => <div key={row.bucket} className={styles.basketSizeRow}>
          <strong>{row.bucket} {row.bucket === "1" ? "позиция" : "позиции"}</strong>
          <div className={styles.basketTrack}><i style={{ width: `${row.receipts / maxReceipts * 100}%` }}/></div>
          <span>{formatNumber(row.receipts)} чеков</span><b>{formatRub(row.averageRevenue)} / чек</b>
        </div>)}
      </div> : <AnalyticsEmpty text="За период нет данных по составу чеков."/>}
    </section>
    <section className="analytics-panel" id="basket-intelligence">
      <header className="analytics-panel-heading compact"><div><h2>Часто покупают вместе</h2><span>Пары товаров минимум из двух чеков</span></div></header>
      {basketPairs.length ? <TableSort searchLabel="Найти пару товаров">
        <div className={`${styles.tableScroll} ${styles.pairScroll}`} role="region" aria-label="Популярные сочетания товаров" tabIndex={0}>
          <table className={`analytics-table ${styles.pairTable}`}>
            <thead><tr><SortHeader column="name">Пара товаров</SortHeader><SortHeader column="baskets" defaultDirection="desc">Чеков</SortHeader><SortHeader column="support" defaultDirection="desc">Доля чеков</SortHeader><SortHeader column="confidence" defaultDirection="desc" title="Более сильная из двух условных долей">Связь пары</SortHeader></tr></thead>
            <SortBody emptyColSpan={4} rows={basketPairs.map((pair) => ({ key: `${pair.leftKey}:${pair.rightKey}`,
              values: {name: `${pair.leftName} + ${pair.rightName}`, baskets: pair.baskets, support: pair.support, confidence: pair.confidence},
              searchText: `${pair.leftName} ${pair.rightName} ${formatNumber(pair.baskets)} ${formatPercent(pair.support)} ${formatPercent(pair.confidence)}`,
              content: <tr><td><strong>{pair.leftName}</strong><span>+ {pair.rightName}</span></td><td>{formatNumber(pair.baskets)}</td><td>{formatPercent(pair.support)}</td><td>{formatPercent(pair.confidence)}</td></tr>
            }))}/>
          </table>
        </div>
      </TableSort> : <AnalyticsEmpty text="Для устойчивых пар пока недостаточно повторяющихся чеков."/>}
    </section>
  </div>;
}

function AnalyticsEmpty({ text }: { text: string }) {
  return <div className="analytics-section-empty"><ReceiptText size={21} /><span>{text}</span></div>;
}
