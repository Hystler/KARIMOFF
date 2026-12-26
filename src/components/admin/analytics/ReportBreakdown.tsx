"use client";

import { useState } from "react";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import s from "./ReportBreakdown.module.css";

type Part = { label: string; value: number | null; color?: string };
type BreakdownProps = {
  parts: Part[];
  totalLabel: string;
  unit?: "guests" | "rub";
  empty: string;
};

const palette = [
  "var(--analytics-ink)",
  "var(--channel-aggregator)",
  "var(--channel-mobile)",
  "#c05e99",
  "var(--channel-web)",
  "#d56689"
];

export function ReportBreakdown({ parts, totalLabel, unit = "rub", empty }: BreakdownProps) {
  const [selected, select] = useState<string | null>(null);
  const [hover, preview] = useState<string | null>(null);
  const format = (amount: number) => unit === "guests" ? formatNumber(amount) : formatRub(amount, 2);
  const rows = parts.map(({ label, value, color }, index) => ({
    label,
    value: value === null ? null : unit === "rub" ? Math.round(value * 100) / 100 : value,
    color: color ?? palette[index % palette.length]
  }));
  const amounts = rows.flatMap(row => row.value === null ? [] : [row.value]);
  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  const low = Math.min(0, ...amounts);
  const high = Math.max(0, ...amounts);
  if (!high && !low) return <p className={s.empty}>{empty}</p>;

  // A negative contribution has no meaningful angular share. Keep the same zero axis for every row.
  if (low < 0) {
    const scale = 100 / (high - low);
    return (
      <div className={s.bars}>
        {rows.map(({ label, value, color }) => (
          <div key={label}>
            <div className={s.caption}><span>{label}</span><b>{value === null ? "—" : format(value)}</b></div>
            <div className={s.track} aria-hidden="true">
              <span style={{ left: `${-low * scale}%` }} />
              {value !== null && <i style={{
                background: value < 0 ? "var(--admin-danger-text)" : color,
                left: `${(Math.min(0, value) - low) * scale}%`,
                width: `${Math.abs(value) * scale}%`
              }} />}
            </div>
          </div>
        ))}
        <div className={s.caption}><span>{totalLabel}</span><b>{format(total)}</b></div>
      </div>
    );
  }

  const active = rows.find(row => row.value && row.label === (hover ?? selected));
  const positive = rows.filter(row => row.value !== null && row.value > 0);
  const center = format(active?.value ?? total);
  const arcs = positive.map((row, index) => {
    const share = 100 * row.value! / total;
    const previous = positive.slice(0, index).reduce((sum, part) => sum + part.value!, 0);
    const start = 100 * previous / total;
    const gap = positive.length > 1 ? Math.min(0.55, share * 0.1) : 0;
    return { row, start, share, gap };
  });
  return (
    <div className={s.chart}>
      <div className={s.ring} aria-hidden="true">
        <svg viewBox="0 0 120 120" fill="none">
          {arcs.map(({ row, start, share, gap }) => (
              <circle key={row.label} cx="60" cy="60" r="51" pathLength={100}
                transform="rotate(-90 60 60)" stroke={row.color} strokeWidth="14"
                strokeDasharray={`${share - gap} ${100 - share + gap}`} strokeDashoffset={-start - gap / 2}
                opacity={!active || active === row ? 1 : 0.23}
                onMouseEnter={() => preview(row.label)} onMouseLeave={() => preview(null)}
              />
          ))}
        </svg>
        <div>
          <strong data-long={center.length > 11}>{center}</strong>
          <span>{active?.label ?? totalLabel}</span>
        </div>
      </div>
      <div className={s.legend}>
        {rows.map(({ label, value, color }) => (
          <button key={label} type="button" aria-pressed={selected === label} disabled={!value}
            onMouseEnter={() => preview(value ? label : null)} onMouseLeave={() => preview(null)}
            onClick={() => {
              preview(null);
              select(selected === label ? null : label);
            }}>
            <i style={{ background: value ? color : "var(--admin-border)" }} />
            {label}
            <b>{value === null ? "—" : format(value)}</b>
            <span>{value === null ? "—" : formatPercent(100 * value / total)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
