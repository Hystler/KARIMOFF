"use client";

import { useMemo, useState } from "react";
import { channelColors, getChannelLabel } from "@/lib/analytics/channels";
import { formatNumber, formatRub } from "@/lib/format";
import type { AnalyticsMetric, TimeSeriesPoint } from "@/lib/analytics/types";

const WIDTH = 960;
const HEIGHT = 300;
const PAD_X = 0;
const PAD_Y = 24;

function formatMetric(value: number, metric: AnalyticsMetric) {
  if (metric === "revenue" || metric === "average_check" || metric === "refunds") return formatRub(value, 1);
  return formatNumber(value, 1);
}

function chartY(value: number, min: number, max: number) {
  const height = HEIGHT - PAD_Y * 2;
  const span = Math.max(1, max - min);
  return PAD_Y + height - ((value - min) / span) * height;
}

function points(values: number[], min: number, max: number) {
  if (!values.length) return "";
  const width = WIDTH - PAD_X * 2;
  return values
    .map((value, index) => {
      const x = values.length === 1 ? WIDTH / 2 : PAD_X + (index / (values.length - 1)) * width;
      const y = chartY(value, min, max);
      return `${x},${y}`;
    })
    .join(" ");
}

export function AnalyticsTrendChart({
  data,
  metric,
  breakdown
}: {
  data: TimeSeriesPoint[];
  metric: AnalyticsMetric;
  breakdown: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const series = useMemo(() => {
    const current = data.map((point) => point.value);
    const previous = data.map((point) => point.previousValue ?? 0);
    const channelNames = Array.from(new Set(data.flatMap((point) => Object.keys(point.channels ?? {}))));
    const channels = channelNames.map((channel) => ({
      id: channel,
      values: data.map((point) => point.channels?.[channel as keyof typeof point.channels] ?? 0)
    }));
    return { current, previous, channels };
  }, [data]);
  const allValues = breakdown
    ? series.channels.flatMap((item) => item.values)
    : [...series.current, ...series.previous];
  const minimum = Math.min(0, ...allValues);
  const maximum = Math.max(0, ...allValues);
  const baselineY = chartY(0, minimum, maximum);
  const activePoint = active === null ? null : data[active];
  const x = (i: number) => (data.length === 1 ? 50 : (i * 100) / (data.length - 1));
  const ticks = (count: number) =>
    Array.from(
      new Set(Array.from({ length: count }, (_, i) => Math.round(((data.length - 1) * i) / (count - 1))))
    );
  const yLabel = Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 });
  const currency = ["revenue", "average_check", "refunds"].includes(metric);
  const last = data.length - 1;
  const cursor = Math.min(last, active ?? last);

  if (!data.length || allValues.every((value) => value === 0)) {
    return (
      <div className="analytics-chart-empty">
        <strong>За выбранный период нет значений этого показателя</strong>
        <span>Измените период или канал, чтобы увидеть динамику.</span>
      </div>
    );
  }

  return (
    <div className="analytics-chart-wrap">
      <div className="analytics-plot" onMouseLeave={() => setActive(null)}>
        {[0, 1, 2, 3, 4].map((line) => {
          const tick = maximum - ((maximum - minimum) * line) / 4;
          return (
            <span
              className="analytics-y-label"
              key={line}
              aria-hidden="true"
              style={{ top: (chartY(tick, minimum, maximum) / HEIGHT) * 100 + "%" }}
            >
              {yLabel.format(tick)}
              {currency ? " ₽" : ""}
            </span>
          );
        })}
        <svg
          preserveAspectRatio="none"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="analytics-trend-chart"
          role="img"
          aria-label="График динамики продаж"
        >
          <defs>
            <linearGradient id="analytics-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--analytics-ink, #7042d3)" stopOpacity="0.24" />
              <stop offset="1" stopColor="var(--analytics-ink, #7042d3)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((line) => {
            const y = PAD_Y + ((HEIGHT - PAD_Y * 2) / 4) * line;
            return (
              <line key={line} x1={PAD_X} x2={WIDTH - PAD_X} y1={y} y2={y} className="analytics-chart-grid" />
            );
          })}
          <line
            x1={PAD_X}
            x2={WIDTH - PAD_X}
            y1={baselineY}
            y2={baselineY}
            className="analytics-chart-zero"
          />
          {!breakdown ? (
            <>
              {last > 0 && (
                <polygon
                  points={`${PAD_X},${baselineY} ${points(series.current, minimum, maximum)} ${WIDTH - PAD_X},${baselineY}`}
                  fill="url(#analytics-area)"
                />
              )}
              <polyline
                points={points(series.previous, minimum, maximum)}
                className="analytics-chart-previous"
              />
              <polyline
                points={points(series.current, minimum, maximum)}
                className="analytics-chart-current"
              />
            </>
          ) : (
            series.channels.map((item) => (
              <polyline
                key={item.id}
                points={points(item.values, minimum, maximum)}
                fill="none"
                stroke={channelColors[item.id as keyof typeof channelColors] ?? "#655f71"}
                vectorEffect="non-scaling-stroke"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))
          )}
        </svg>
        {activePoint && <i className="analytics-chart-guide" style={{ left: x(cursor) + "%" }} />}
        {(activePoint || last === 0) &&
          (breakdown ? series.channels : [{ id: "total", values: series.current }]).map((line) => (
            <i
              key={line.id}
              className="analytics-chart-dot"
              style={{
                left: x(cursor) + "%",
                top: (chartY(line.values[cursor], minimum, maximum) / HEIGHT) * 100 + "%",
                background:
                  line.id === "total" ? "var(--analytics-ink, #7042d3)" : channelColors[line.id as keyof typeof channelColors]
              }}
            />
          ))}
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={cursor}
          aria-label="Значение на графике по датам"
          aria-valuetext={data[cursor].label + ", " + formatMetric(data[cursor].value, metric)}
          onChange={(e) => setActive(e.target.valueAsNumber)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setActive(Math.min(last, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * last))));
          }}
          onFocus={() => setActive(cursor)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setActive(null);
          }}
        />
        {[7, 3].map((count) => (
          <div key={count} className="analytics-chart-labels" data-count={count} aria-hidden="true">
            {ticks(count).map((i) => (
              <span
                key={data[i].key}
                style={{
                  left: x(i) + "%",
                  transform:
                    i === 0 && last ? "none" : i === last && last ? "translateX(-100%)" : "translateX(-50%)"
                }}
              >
                {data[i].label}
              </span>
            ))}
          </div>
        ))}
      </div>
      {activePoint ? (
        <div className="analytics-chart-tooltip" data-left={cursor > last / 2} role="status">
          <strong>{activePoint.label}</strong>
          {breakdown ? (
            series.channels.map((line) => (
              <span key={line.id}>
                {getChannelLabel(line.id)} · {formatMetric(line.values[cursor], metric)}
              </span>
            ))
          ) : (
            <>
              <span>Текущий период · {formatMetric(activePoint.value, metric)}</span>
              {activePoint.previousValue !== null && (
                <span>Сравнение · {formatMetric(activePoint.previousValue, metric)}</span>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
