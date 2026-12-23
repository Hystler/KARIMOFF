import type { DemandHistory } from "@/lib/analytics/demand-history";
import { addCalendarDays } from "@/lib/analytics/periods";
import { formatNumber } from "@/lib/format";
import styles from "./ScenarioDetails.module.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const dateLabel = (date: string) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
const trendLabel = (value: number | null) => value === null ? "—" : `${value > 0 ? "+" : ""}${formatNumber(value, 1)}%`;

export function DemandHistoryPanel({ history, applyTrend }: { history: DemandHistory | null; applyTrend?: (value: number) => void }) {
  if (!history) return <div className={styles.subtleBox}><h3>История спроса</h3><p className={styles.historySummary}>Не удалось загрузить историю. Можно задать собственные допущения.</p></div>;
  const maxOrders = Math.max(1, ...history.weekdays.map((day) => day.averageOrders));
  return <div className={styles.subtleBox}>
    <header className={styles.historyTitle}><h3>История спроса</h3><span className={styles.label}>Факт учёта</span></header>
    <p className={styles.historySummary}>{dateLabel(history.from)} — {dateLabel(addCalendarDays(history.endExclusive, -1))} · {history.calendarDays} календарных дней, из них {history.activeDays} с заказами. Даты без заказов входят в среднее.</p>
    <dl className={styles.trendMetrics}>
      <div><dt className={styles.label}>Заказы</dt><dd>{trendLabel(history.orderTrend)}</dd></div>
      <div><dt className={styles.label}>Выручка</dt><dd>{trendLabel(history.revenueTrend)}</dd></div>
    </dl>
    <p className={styles.historySummary}>Последние 14 завершённых дней против предыдущих 14. Дней с заказами в каждом окне {history.recent.activeDays} и {history.before.activeDays} соответственно.</p>
    {history.orderTrend === null ? <p className={styles.historySummary}>Для оценки тренда нужны продажи минимум в 7 днях каждого окна.</p> : applyTrend && Math.abs(history.orderTrend) <= 100 ? <button type="button" className={styles.primary} onClick={() => applyTrend(Math.round(history.orderTrend!))}>Взять тренд заказов в расчёт</button> : null}
    {history.activeDays > 0 && <div className={styles.weekdayGrid} aria-label="Среднее число заказов по дням недели">
      <p className={styles.label}>Среднее за день недели</p>
      {history.weekdays.map((day) => <div className={styles.weekdayRow} key={day.weekday}>
        <span>{weekdays[day.weekday]}</span><div className={styles.track} aria-hidden="true"><div className={styles.fill} style={{ width: `${100 * day.averageOrders / maxOrders}%` }}/></div><span className={styles.weekdayValue} title={`${day.activeDays} из ${day.calendarDays} дней с заказами`}>{formatNumber(day.averageOrders, 1)} зак.</span>
      </div>)}
    </div>}
    <p className={styles.historySummary}>Для оценки годовой сезонности нужна история нескольких сезонов. Здесь видна повторяемость недели. Сезонный коэффициент можно задать вручную.</p>
  </div>;
}
