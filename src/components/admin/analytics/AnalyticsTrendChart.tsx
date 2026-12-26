"use client";

import { useId, useMemo, useState, type CSSProperties, type PointerEvent } from "react";
import { channelColors, getChannelLabel } from "@/lib/analytics/channels";
import { calculateMetricDelta } from "@/lib/analytics/metrics";
import { ANALYTICS_CHANNELS, type AnalyticsMetric, type TimeSeriesPoint } from "@/lib/analytics/types";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import styles from "./AnalyticsTrendChart.module.css";

const WIDTH = 960;
const HEIGHT = 300;
const metricLabels = {
  revenue: "Выручка",
  sales: "Продажи",
  average_check: "Средний чек",
  items: "Товары",
  refunds: "Возвраты"
};

function formatMetric(value: number, metric: AnalyticsMetric) {
  if (metric === "sales") return formatNumber(value);
  if (metric === "items") return formatNumber(value, 3) + " шт.";
  return formatRub(value, 2);
}

function chartY(value: number, minimum: number, maximum: number) {
  return ((maximum - value) / (maximum - minimum)) * HEIGHT;
}

function axisScale(allValues: number[], metric: AnalyticsMetric) {
  const minimum = Math.min(0, ...allValues);
  const maximum = Math.max(0, ...allValues);
  const target = Math.max((maximum - minimum) / 5, metric === "sales" ? 1 : 0.001);
  const unit = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 3, 4, 5, 6, 8, 10]
    .map((size) => size * unit)
    .find((size) => size >= target && (metric !== "sales" || Number.isInteger(size))) ?? 10 * unit;
  const bottom = Math.floor(minimum / step);
  const top = Math.ceil(maximum / step);
  const ticks = Array.from({ length: top - bottom + 1 }, (_, index) => (top - index) * step);
  return { minimum: bottom * step, maximum: top * step, ticks };
}

type Line = {
  id: string;
  label: string;
  color: string;
  values: (number | null)[];
};

function chartLines(data: TimeSeriesPoint[], breakdown: boolean): Line[] {
  if (breakdown) {
    const channels = ANALYTICS_CHANNELS.filter((id) => data.some((point) => point.channels?.[id] != null));
    return channels.map((id) => ({
      id,
      label: getChannelLabel(id),
      color: channelColors[id],
      values: data.map((point) => point.channels?.[id] ?? 0)
    }));
  }
  return [
    {
      id: "previous",
      label: "Сравнение",
      color: "var(--trend-comparison, color-mix(in srgb, var(--admin-muted) 65%, var(--acore-lilac)))",
      values: data.map((point) => point.previousValue)
    },
    {
      id: "current",
      label: "Текущий период",
      color: "var(--analytics-ink)",
      values: data.map((point) => point.value)
    }
  ];
}

export function AnalyticsTrendChart({
  data,
  metric,
  breakdown,
  incompleteFrom
}: {
  data: TimeSeriesPoint[];
  metric: AnalyticsMetric;
  breakdown: boolean;
  incompleteFrom?: number;
}) {
  const gradient = useId();
  const [active, setActive] = useState<number | null>(null);
  const lines = useMemo(() => chartLines(data, breakdown), [data, breakdown]);
  const allValues = lines.flatMap((line) => line.values).filter((value) => value !== null);
  if (!data.length || allValues.every((value) => value === 0)) {
    return (
      <div className="analytics-chart-empty">
        <strong>За выбранный период нет значений этого показателя</strong>
        <span>Измените период или канал, чтобы увидеть динамику.</span>
      </div>
    );
  }

  const { minimum, maximum, ticks } = axisScale(allValues, metric);
  const baselineY = chartY(0, minimum, maximum);
  const y = (value: number) => chartY(value, minimum, maximum);
  const last = data.length - 1;
  const incomplete = incompleteFrom !== undefined && incompleteFrom >= 0 && incompleteFrom <= last
    ? incompleteFrom
    : data.length;
  const lastComplete = incomplete - 1;
  const x = (index: number) => last ? index / last : 0.5;
  const cursor = Math.min(last, active ?? last);
  const point = data[cursor];
  const progress = cursor >= incomplete ? "Период ещё не завершён" : null;
  const selected = lines.flatMap((line) => {
    const value = line.values[cursor];
    return value === null ? [] : [{ ...line, value, formatted: formatMetric(value, metric) }];
  }).reverse();
  const change = breakdown || point.previousValue === null
    ? null
    : calculateMetricDelta(point.value, point.previousValue);
  const changeText = change && [
    change.absolute > 0 ? "+" : "",
    change.percent === null ? formatMetric(change.absolute, metric) : formatPercent(change.percent)
  ].join("");
  const axis = new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 3 });
  const suffix = metric === "sales" ? "" : metric === "items" ? " шт." : " ₽";

  function linePath(values: Line["values"], start: number, end: number) {
    // Restart after every gap so missing history never creates a false zero.
    return values.slice(start, end + 1).map((value, offset, segment) => {
      if (value === null) return "";
      const command = segment[offset - 1] == null ? "M" : "L";
      return `${command}${x(start + offset) * WIDTH} ${y(value)}`;
    }).join(" ");
  }

  function selectPoint(event: PointerEvent<HTMLInputElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.round(((event.clientX - box.left) / box.width) * last);
    setActive(Math.min(last, Math.max(0, index)));
  }

  return (
    <div className={styles.chart}>
      <div className={styles.scale} aria-hidden="true">
        {ticks.map((tick) => <span key={tick}>{axis.format(tick)}{suffix}</span>)}
      </div>
      <div className={styles.plot} style={{ "--cursor-x": x(cursor) * 100 + "%" } as CSSProperties}>
        <svg
          preserveAspectRatio="none"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className={styles.graph}
          role="img"
          aria-label={`Динамика показателя «${metricLabels[metric]}»${breakdown ? " по каналам" : ""}`}
        >
          <defs>
            <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={HEIGHT}>
              <stop offset="0" stopColor="var(--analytics-ink)" stopOpacity="0.22" />
              <stop offset={baselineY / HEIGHT} stopColor="var(--analytics-ink)" stopOpacity="0.015" />
              <stop offset="1" stopColor="var(--analytics-ink)" stopOpacity="0.17" />
            </linearGradient>
          </defs>
          {ticks.map((tick) => (
            <line key={tick} x1="0" x2={WIDTH} y1={y(tick)} y2={y(tick)}
              className={tick === 0 ? styles.zero : styles.grid} />
          ))}
          {lines.map((line) => {
            const end = line.id === "previous" ? last : lastComplete;
            const path = linePath(line.values, 0, end);
            return (
              <g key={line.id}>
                {line.id === "current" && last > 0 && (
                  <path
                    d={`${end < last ? linePath(line.values, 0, last) : path} L${WIDTH} ${baselineY} L0 ${baselineY} Z`}
                    fill={`url(#${gradient})`}
                  />
                )}
                <path d={path} className={styles.line} data-series={line.id} stroke={line.color} />
                {end < last && (
                  <path
                    d={linePath(line.values, Math.max(0, end), last)}
                    className={styles.line}
                    data-series="incomplete"
                    stroke={line.color}
                  />
                )}
              </g>
            );
          })}
        </svg>
        {active !== null && <i className={styles.guide} />}
        {lines.map((line) => line.values.map((value, index, values) => {
          if (value === null) return null;
          const isolated = values[index - 1] == null && values[index + 1] == null;
          const focused = active !== null && index === cursor;
          const marked = line.id === "current" && (last <= 12 || index === lastComplete);
          const pending = line.id !== "previous" && index >= incomplete;
          if (!isolated && !focused && !marked && !(pending && index === last)) return null;
          return (
            <i key={line.id + index} className={styles.dot} data-focused={focused} data-pending={pending} style={{
              left: x(index) * 100 + "%",
              top: y(value) / HEIGHT * 100 + "%",
              color: line.color
            }} />
          );
        }))}
        <input
          className={styles.range}
          type="range"
          min={0}
          max={last}
          step={1}
          value={cursor}
          aria-label="Значение на графике по датам"
          aria-valuetext={[
            point.label,
            ...(progress ? [progress] : []),
            ...selected.map((line) => line.label + " " + line.formatted),
            ...(changeText ? ["Изменение " + changeText] : [])
          ].join(", ")}
          onChange={(event) => setActive(event.target.valueAsNumber)}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
            selectPoint(event);
          }}
          onPointerMove={selectPoint}
          onPointerLeave={(event) => {
            if (event.pointerType !== "touch") setActive(null);
          }}
          onFocus={() => setActive(cursor)}
          onBlur={() => setActive(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setActive(null);
          }}
        />
        {[7, 3, 2].map((count) => {
          const intervals = Math.min(count - 1, last);
          return (
            <div key={count} className={styles.dates} data-count={count} aria-hidden="true">
              {Array.from({ length: intervals + 1 }, (_, i) => {
                const index = intervals ? Math.round(last * i / intervals) : 0;
                return (
                  <span key={data[index].key} style={{ left: x(index) * 100 + "%" }}>
                    {data[index].label.split("–")[0]}
                  </span>
                );
              })}
            </div>
          );
        })}
        {active !== null && (
          <div
            className={styles.tooltip}
            data-right={cursor > last / 2}
            data-below={y(selected[0].value) < HEIGHT / 2}
            aria-hidden="true"
          >
            <div>
              <strong>{point.label}</strong>
              {changeText && <b>{changeText}</b>}
            </div>
            {selected.map((line) => (
              <div key={line.id}>
                <span><i style={{ background: line.color }} />{line.label}</span>
                <strong>{line.formatted}</strong>
              </div>
            ))}
            {progress && <span>{progress}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
