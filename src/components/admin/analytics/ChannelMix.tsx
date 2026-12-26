"use client";

import { useState } from "react";
import { ArrowDown } from "lucide-react";
import { channelColors, getChannelLabel } from "@/lib/analytics/channels";
import type { AnalyticsChannel, RevenueMixRow } from "@/lib/analytics/types";
import { formatNumber, formatPercent } from "@/lib/format";
import s from "./AnalyticsOverview.module.css";

export function ChannelMix({ rows }: { rows: RevenueMixRow[] }) {
  const [pinned, setPinned] = useState<AnalyticsChannel | null>(null);
  const [hover, setHover] = useState<AnalyticsChannel | null>(null);
  const sorted = rows.filter((row) => row.sales > 0).sort((a, b) => b.sales - a.sales);
  const total = sorted.reduce((sum, row) => sum + row.sales, 0);
  const active = sorted.find((row) => row.channel === (hover ?? pinned));
  return (
    <section className={s.mix}>
      <header>
        <h2>Каналы продаж</h2>
        <a aria-label="К выручке по каналам" title="Выручка по каналам" href="#channels">
          <ArrowDown size={16} />
        </a>
      </header>
      {total ? (
        <>
          <div className={s.ring} aria-hidden="true">
            <svg viewBox="0 0 120 120" fill="none">
              {sorted.map((row, i) => {
                const portion = (row.sales / total) * 100;
                const offset = (sorted.slice(0, i).reduce((sum, item) => sum + item.sales, 0) / total) * 100;
                const gap = sorted.length > 1 ? Math.min(0.63, portion * 0.12) : 0;
                return (
                  <circle
                    key={row.channel}
                    cx="60"
                    cy="60"
                    r="51"
                    pathLength={100}
                    transform="rotate(-90 60 60)"
                    stroke={channelColors[row.channel]}
                    strokeWidth="12"
                    strokeDasharray={`${portion - gap} ${100 - portion + gap}`}
                    strokeDashoffset={-offset - gap / 2}
                    opacity={!active || active === row ? 1 : 0.22}
                    onMouseEnter={() => setHover(row.channel)}
                    onMouseLeave={() => setHover(null)}
                  />
                );
              })}
            </svg>
            <div>
              <strong>{formatNumber(active?.sales ?? total)}</strong>
              <span>{active ? getChannelLabel(active.channel) : "Всего продаж"}</span>
            </div>
          </div>
          <div className={s.mixList}>
            {sorted.map((row) => (
              <button
                type="button"
                key={row.channel}
                aria-pressed={pinned === row.channel}
                onMouseEnter={() => setHover(row.channel)}
                onMouseLeave={() => setHover(null)}
                onClick={() => {
                  setHover(null);
                  setPinned((prev) => (prev === row.channel ? null : row.channel));
                }}
                aria-label={
                  getChannelLabel(row.channel) +
                  ", продаж — " +
                  formatNumber(row.sales) +
                  ", доля — " +
                  formatPercent((row.sales / total) * 100)
                }
              >
                <i style={{ background: channelColors[row.channel] }} />
                {getChannelLabel(row.channel)}
                <span>{formatNumber(row.sales)}</span>
                <b>{formatPercent((row.sales / total) * 100)}</b>
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className={s.noSales}>За этот период нет завершённых продаж.</p>
      )}
    </section>
  );
}
