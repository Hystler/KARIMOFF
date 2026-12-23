import Link from "next/link";
import { ArrowDown, ArrowRight, CalendarDays } from "lucide-react";
import { getHallDashboard, hallReadOnly } from "@/lib/analytics/hall";
import { hallPercent, type HallDashboard } from "@/lib/analytics/hall-model";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "@/lib/analytics/types";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { TableSort, SortHeader, SortBody } from "../TableSort";
import { HallHeatmap } from "./HallHeatmap";
import { HallReceiptPanel } from "./HallReceiptPanel";
import styles from "./HallReport.module.css";

function money(value: number | null, digits = 0) {
  return value === null ? "—" : formatRub(value, digits);
}
function duration(value: number | null) {
  if (value === null) return "—";
  const minutes = Math.round(value);
  return minutes < 60 ? `${minutes} мин` : `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
}
function dayLabel(day: string) {
  return new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}
function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className={styles.metric}><dt>{label}</dt><dd>{value}</dd><small>{detail}</small></div>;
}

function VisitOverview({ data }: { data: HallDashboard }) {
  const walkInPercent = hallPercent(data.walkIns, data.visits);
  return <section className={styles.panel}>
    <header className={styles.panelHeading}><div><h2>Фактические визиты</h2><p>{data.periodLabel}</p></div></header>
    <dl className={styles.metrics}>
      <Metric label="Посадки" value={formatNumber(data.visits)} detail={`${formatNumber(data.completedVisits)} завершено`} />
      <Metric label="Гостей в зале" value={formatNumber(data.guests)} detail="По фактически пришедшим" />
      <Metric label="Средняя компания" value={data.averageParty === null ? "—" : `${formatNumber(data.averageParty, 1)} чел.`} detail="Гостей на одну посадку" />
      <Metric label="Средняя длительность" value={duration(data.averageDurationMinutes)} detail="Завершённые визиты" />
      <Metric label="Пришли без брони" value={formatNumber(data.walkIns)} detail={`${formatPercent(walkInPercent)} от посадок`} />
      <Metric label="Оборот столов" value={formatNumber(data.turnsPerTableDay, 1)} detail="Посадок на стол за расчётный день" />
    </dl>
    {data.visits === 0 && <p className={styles.note}>Зарегистрированных посадок за период пока нет.</p>}
  </section>;
}

function BookingQuality({ data }: { data: HallDashboard }) {
  const other = Math.max(0, data.booked - data.cancelled - data.noShows - data.openBookings);
  const outcomes = [
    { title: "Посажены или завершены", value: other, tone: "success" },
    { title: "Отменены", value: data.cancelled, tone: "danger" },
    { title: "Не пришли", value: data.noShows, tone: "warning" },
    { title: "Статус ещё открыт", value: data.openBookings, tone: "neutral" }
  ] as const;
  return <section className={styles.panel}>
    <header className={styles.panelHeading}><div><h2>Итоги бронирования</h2><p>{formatNumber(data.booked)} записей с началом в периоде, без визитов с улицы</p></div></header>
    <div className={styles.outcomes}>
      {outcomes.map(outcome => <div key={outcome.title} className={styles.outcome} data-tone={outcome.tone}>
        <div><span>{outcome.title}</span><strong>{formatNumber(outcome.value)} <small>{formatPercent(hallPercent(outcome.value, data.booked))}</small></strong></div>
        <span className={styles.bar}><i style={{ width: `${hallPercent(outcome.value, data.booked) ?? 0}%` }} /></span>
      </div>)}
    </div>
    <p className={styles.note}>Учитываются статусы, отмеченные сотрудниками. Ожидающие подтверждения и посадки остаются открытыми.</p>
  </section>;
}

function TablePopularity({ data }: { data: HallDashboard }) {
  return <section className={styles.panel}>
    <header className={styles.panelHeading}><div><h2>Популярность столов</h2><p>Посадки за период по фактическим визитам</p></div></header>
    {data.tables.length ? <TableSort initialSort={{ column: "visits", direction: "desc" }}><div className={`${styles.scroll} ${styles.popularity}`}>
      <table className={styles.table}>
        <thead><tr><SortHeader column="table">Стол</SortHeader><SortHeader column="capacity" defaultDirection="desc">Мест</SortHeader><SortHeader column="visits" defaultDirection="desc">Посадок</SortHeader></tr></thead>
        <SortBody rows={data.tables.map(table => ({ key: table.key, values: { table: `${table.label} ${table.room} ${table.location}`, capacity: table.capacity, visits: table.visits }, content: <tr>
          <td><strong>Стол {table.label} · {table.room}</strong><small>{table.location}{!table.active ? " · архив" : ""}</small></td>
          <td>{formatNumber(table.capacity)}</td>
          <td className={styles.tableBars}><span className={styles.bar}><i style={{ width: `${table.visits / (data.tables[0]?.visits || 1) * 100}%` }} /></span><strong>{formatNumber(table.visits)}</strong></td>
        </tr> }))} />
      </table>
    </div></TableSort> : <p className={styles.empty}>Столы появятся после зарегистрированных посадок.</p>}
    <p className={styles.note}>Если компанию разместили за несколькими столами, посадка учитывается для каждого из них. Оборот рассчитывается по столам действующей схемы.</p>
  </section>;
}

function TableRevenueRanking({ data }: { data: HallDashboard }) {
  return <section className={styles.panel}>
    <header className={styles.panelHeading}><div><h2>Рейтинг столов по заказам</h2><p>Выручка, чеки и посещения за период по столам с зарегистрированными посадками</p></div></header>
    {data.tables.length ? <TableSort initialSort={{ column: "revenue", direction: "desc" }} searchLabel="Поиск по столу, залу или точке">
      <div className={styles.scroll}>
        <table className={`${styles.table} ${styles.ranking}`}>
          <thead><tr>
            <SortHeader column="table">Стол</SortHeader>
            <SortHeader column="revenue" defaultDirection="desc">Выручка</SortHeader>
            <SortHeader column="averageCheck" defaultDirection="desc">Средний чек</SortHeader>
            <SortHeader column="revenuePerGuest" defaultDirection="desc">На гостя</SortHeader>
            <SortHeader column="visits" defaultDirection="desc">Посадки</SortHeader>
            <SortHeader column="coverage" defaultDirection="desc">Покрытие чеками</SortHeader>
          </tr></thead>
          <SortBody emptyColSpan={6} rows={data.tables.map(table => ({ key: table.key,
            values: { table: `${table.label} ${table.room} ${table.location}`, revenue: table.revenue, averageCheck: table.averageCheck,
              revenuePerGuest: table.revenuePerGuest, visits: table.visits, coverage: table.coverage },
            searchText: `Стол ${table.label} ${table.room} ${table.location}${table.active ? "" : " архив"}`,
            content: <tr>
              <td><strong>Стол {table.label} · {table.room}</strong><small>{table.location}{!table.active ? " · архив" : ""}</small></td>
              <td><strong>{money(table.revenue, 2)}</strong></td>
              <td>{money(table.averageCheck, 2)}</td>
              <td>{money(table.revenuePerGuest, 2)}</td>
              <td>{formatNumber(table.visits)}{table.sharedVisits > 0 && <small>{formatNumber(table.sharedVisits)} совместных</small>}</td>
              <td>{formatPercent(table.coverage)}<small>{formatNumber(table.linkedVisits)} из {formatNumber(table.visits)}{table.linkedVisits > 0 && table.linkedVisits < 5 ? " · мало данных" : ""}</small></td>
            </tr> }))} />
        </table>
      </div>
    </TableSort> : <p className={styles.empty}>Рейтинг появится после зарегистрированных посадок.</p>}
    <p className={styles.note}>Выручка совместной посадки, число чеков и гостей условно делятся поровну между назначенными столами. Средний чек и выручка на гостя рассчитаны по этим долям. Каждая посадка учитывается у всех её столов. Покрытие показывает долю визитов с известными оплаченными чеками. При малом числе таких визитов (менее 5) и низком покрытии сравнение предварительное. Различия могут отражать размер компаний, время посещения и назначение столов.</p>
  </section>;
}

function ReceiptRevenue({ data, readOnly }: { data: HallDashboard; readOnly: boolean }) {
  return <section className={styles.panel}>
    <header className={styles.panelHeading}>
      <div><h2>Выручка зала</h2><p>По оплаченным чекам, сопоставленным с визитами</p></div>
      <a className={styles.secondaryButton} href="#hall-receipts">{readOnly ? "Визиты и чеки" : "Сопоставить чеки"}<ArrowDown size={16} /></a>
    </header>
    <dl className={`${styles.metrics} ${styles.revenueMetrics}`}>
      <Metric label="Выручка по визитам" value={data.linkedReceipts ? formatRub(data.linkedRevenue) : "—"} detail={`${formatNumber(data.linkedReceipts)} чеков в расчёте`} />
      <Metric label="Выручка на гостя" value={money(data.revenuePerGuest)} detail={`По ${formatNumber(data.linkedGuests)} гостям со связанными чеками`} />
      <Metric label="RevPASH" value={money(data.revpash)} detail="Выручка за доступный место-час" />
      <Metric label="Визиты со связью" value={formatPercent(hallPercent(data.linkedVisits, data.visits))} detail={`${formatNumber(data.linkedVisits)} из ${formatNumber(data.visits)} посадок`} />
    </dl>
    <div className={styles.revenueNote}>
      <div><strong>{formatNumber(data.availableSeatHours, 1)}</strong><span>Расчётных место-часов</span></div>
      <div><strong>{money(data.revpash === null ? null : data.paidRevenueInPeriod)}</strong><span>Оплата за период для RevPASH</span></div>
      <p>Выручка на гостя рассчитана по визитам с известными чеками, включая несколько чеков на компанию. RevPASH делит оплату за период на оценку доступных место-часов по текущей схеме и времени 11:00–21:00. История вместимости и графика работы не ведётся. Отдельные чеки возврата без связи с продажей по визитам не распределяются.</p>
    </div>
    {data.staleLinks > 0 && <p className={styles.status}>{formatNumber(data.staleLinks)} связей требуют проверки после изменения чеков. Они исключены из выручки.</p>}
  </section>;
}

function Forecast({ data, location }: { data: HallDashboard; location: string | null }) {
  const locationId = location?.startsWith("order:location:") ? location.slice("order:location:".length) : null;
  const preparationHref = `/admin/reservations?view=prep${locationId ? `&point=${encodeURIComponent(locationId)}` : ""}`;
  const maxGuests = Math.max(1, ...data.forecast.map(row => row.guests));
  return <section className={styles.panel}>
    <header className={styles.panelHeading}><div><h2>Ближайшие 14 дней</h2><p>Подтверждённые брони, начиная с текущего момента</p></div><span className={styles.counter}><CalendarDays size={16} />{formatNumber(data.forecastTotals.visits)} броней</span></header>
    <dl className={`${styles.metrics} ${styles.forecastMetrics}`}>
      <Metric label="Ожидается гостей" value={formatNumber(data.forecastTotals.guests)} detail="По всем подтверждённым броням" />
      <Metric label="Броней с предзаказом" value={formatNumber(data.forecastTotals.preorderVisits)} detail="Требуют подготовки кухни" />
      <Metric label="Заказано блюд" value={formatNumber(data.forecastTotals.preorderUnits)} detail="Порций в предзаказах" />
    </dl>
    <div className={styles.twoColumns}>
      <div className={styles.dataColumn}>
        <h3>Ожидаемая нагрузка</h3>
        {data.forecast.length ? <div className={styles.scroll}><table className={styles.table}>
          <thead><tr><th scope="col">Дата</th><th scope="col">Броней</th><th scope="col">Гостей</th><th scope="col">Предзаказ, порций</th></tr></thead>
          <tbody>{data.forecast.map(row => <tr key={row.day}>
            <td>{dayLabel(row.day)}</td><td>{formatNumber(row.visits)}</td>
            <td className={styles.tableBars}><span className={styles.bar}><i style={{ width: `${row.guests / maxGuests * 100}%` }} /></span><strong>{formatNumber(row.guests)}</strong></td>
            <td>{formatNumber(row.preorderUnits)}</td>
          </tr>)}</tbody>
        </table></div> : <p className={styles.empty}>Зал этой точки ещё не настроен.</p>}
      </div>
      <div className={styles.dataColumn}>
        <h3>Что приготовить по предзаказам</h3>
        {data.forecastDishes.length ? <TableSort initialSort={{ column: "units", direction: "desc" }}><div className={`${styles.scroll} ${styles.popularity}`}><table className={styles.table}>
          <thead><tr><SortHeader column="name">Блюдо</SortHeader><SortHeader column="units" defaultDirection="desc">Порций</SortHeader><SortHeader column="visits" defaultDirection="desc">Броней</SortHeader></tr></thead>
          <SortBody rows={data.forecastDishes.map(dish => ({ key: dish.id, values: { name: dish.name, units: dish.units, visits: dish.visits }, content: <tr><td><strong>{dish.name}</strong></td><td>{formatNumber(dish.units)}</td><td>{formatNumber(dish.visits)}</td></tr> }))} />
        </table></div></TableSort> : <p className={styles.empty}>Подтверждённых предзаказов в ближайшие дни нет.</p>}
        <p className={styles.note}>Предзаказы отражают план кухни. Доступна детализация по дате и нужным ингредиентам.</p>
        <Link className={styles.secondaryButton} href={preparationHref}>Открыть подготовку<ArrowRight size={16} /></Link>
      </div>
    </div>
  </section>;
}

export async function HallReport({ filters, range, scope }: { filters: AnalyticsFilters; range: AnalyticsRange; scope: AnalyticsScope }) {
  const data = await getHallDashboard({ filters, range, scope });
  const readOnly = hallReadOnly();
  return <div className={styles.report}>
    <VisitOverview data={data} />
    <HallHeatmap cells={data.heatmap} />
    <section className={`${styles.panel} ${styles.capacitySummary}`} aria-label="Доступная вместимость и заполнение">
      <div><span>Заполнение мест</span><strong>{formatPercent(data.seatFill)}</strong></div>
      <div><span>Текущая вместимость</span><strong>{formatNumber(data.currentSeats)} мест · {formatNumber(data.currentTables)} столов</strong></div>
      <p>Место-часы занятости рассчитаны по числу пришедших гостей и времени между посадкой и завершением визита. Для незавершённых визитов учитывается истекшее время. Основание оценки — действующая схема и интервал работы 11:00–21:00.
        {data.outsideHoursVisits > 0 && ` Посадок вне этого интервала: ${formatNumber(data.outsideHoursVisits)}.`}
        {data.archivedLayoutVisits > 0 && ` Посадок в архивных залах без текущей вместимости: ${formatNumber(data.archivedLayoutVisits)}.`}</p>
    </section>
    <div className={styles.twoColumns}><BookingQuality data={data} /><TablePopularity data={data} /></div>
    <ReceiptRevenue data={data} readOnly={readOnly} />
    <TableRevenueRanking key={`${filters.location}:${range.fromDateKey}:${range.toDateKeyExclusive}`} data={data} />
    <Forecast data={data} location={filters.location} />
    <HallReceiptPanel key={`${filters.location}:${range.fromDateKey}:${range.toDateKeyExclusive}`} rows={data.visitRows} readOnly={readOnly} />
  </div>;
}
