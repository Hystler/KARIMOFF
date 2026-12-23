"use client";
import { useState } from "react";
import s from "./Reports.module.css";
import { formatNumber } from "@/lib/format";

export function Numeric({
  label,
  value,
  change,
  max = 1000000000
}: {
  label: string;
  value: number;
  change: (amount: number) => void;
  max?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = (text: string) => Number(text.replace(/\s/g, "").replace(",", "."));
  const valid = (text: string) =>
    /^\d*(?:[.,]\d{0,2})?$/.test(text.replace(/\s/g, "")) &&
    Number.isFinite(parsed(text)) &&
    parsed(text) <= max;
  return (
    <label className={s.field}>
      <span>{label}</span>
      <input
        aria-label={label}
        inputMode="decimal"
        value={draft ?? formatNumber(value, 2)}
        aria-invalid={draft !== null && !valid(draft)}
        onFocus={(e) => {
          setDraft(String(Math.round(value * 100) / 100).replace(".", ","));
          e.currentTarget.select();
        }}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          if (valid(v)) change(parsed(v));
        }}
      />
      {draft !== null && !valid(draft) && (
        <small role="alert">От 0 до {formatNumber(max)}. До двух знаков после запятой.</small>
      )}
    </label>
  );
}

export function Slider({
  label,
  value,
  change,
  min,
  max,
  step = 1,
  unit = "%"
}: {
  label: string;
  value: number;
  change: (n: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
}) {
  const display = (value > 0 && min < 0 ? "+" : "") + formatNumber(value, 2) + " " + unit;
  return (
    <label>
      <span className={s.rangeLabel}>
        {label}
        <output>{display}</output>
      </span>
      <input
        aria-label={label}
        aria-valuetext={display}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
    </label>
  );
}
