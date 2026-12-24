"use client";

import { useState, type CSSProperties } from "react";
import { formatNumber, formatPercent } from "@/lib/format";
import { formatHour, formatHours, formatOperatingInterval } from "@/lib/analytics/operating-hours";
import type { HallHeatmapCell } from "@/lib/analytics/hall-model";
import styles from "./HallReport.module.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

export function HallHeatmap({ cells }: { cells: HallHeatmapCell[] }) {
  const [metric, setMetric] = useState<"fill" | "visits">("fill");
  const hours = cells.filter(cell => cell.weekday === 1).map(cell => cell.hour);
  const maxVisits = Math.max(1, ...cells.map(cell => cell.visits));
  const maxFill = Math.max(1, ...cells.map(cell => cell.fill ?? 0));
  return (
    <section className={styles.panel}>
      <header className={styles.panelHeading}>
        <div><h2>Зал по дням и часам</h2><p>Местное время каждой точки · {formatHours(hours)}</p></div>
        <div className={styles.segmented} role="group" aria-label="Показатель тепловой карты">
          <button type="button" aria-pressed={metric === "fill"} onClick={() => setMetric("fill")}>Заполнение мест</button>
          <button type="button" aria-pressed={metric === "visits"} onClick={() => setMetric("visits")}>Посадки</button>
        </div>
      </header>
      <div className={styles.scroll}>
        <table className={styles.heatmap}>
          <caption className={styles.visuallyHidden}>{metric === "fill" ? "Заполнение мест по дням недели и часам" : "Количество посадок по дням недели и часам"}</caption>
          <thead><tr><th scope="col">День</th>{hours.map(hour => <th key={hour} scope="col">{formatHour(hour)}</th>)}</tr></thead>
          <tbody>{weekdays.map((weekday, index) => (
            <tr key={weekday}><th scope="row">{weekday}</th>
              {cells.filter(cell => cell.weekday === index + 1).map(cell => {
                const value = metric === "fill" ? cell.fill : cell.visits;
                const intensity = metric === "fill" ? (cell.fill ?? 0) / maxFill * 100 : cell.visits / maxVisits * 100;
                const label = `${weekday}, ${formatOperatingInterval(cell.hour)}. Посадок: ${formatNumber(cell.visits)}. Заполнение мест: ${formatPercent(cell.fill)}.`;
                return <td key={cell.hour} title={label} aria-label={label} style={{ "--heat": intensity } as CSSProperties}>
                  {metric === "fill" ? formatPercent(value, 0) : formatNumber(value)}
                </td>;
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <footer className={styles.heatFooter}>
        <span>Цвет показывает относительное {metric === "fill" ? "заполнение мест" : "число посадок"} за период.</span>
        <div className={styles.legend} aria-hidden="true"><span>Меньше</span><i /><i /><i /><i /><i /><span>Больше</span></div>
      </footer>
    </section>
  );
}
