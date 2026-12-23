import type { ReactNode } from "react";
import { formatNumber, formatRub } from "@/lib/format";
import s from "./Reports.module.css";

export function delta(value: number, digits = 0) {
  return (
    (value >= 0.5 * 10 ** -digits ? "+" : "") +
    formatRub(Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value, digits)
  );
}
export function tone(value: number) {
  return value < -0.0049 ? "loss" : value > 0.0049 ? "gain" : undefined;
}
export function Stat({
  name,
  value,
  detail,
  signal
}: {
  name: string;
  value: ReactNode;
  detail?: ReactNode;
  signal?: number;
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd data-tone={signal === undefined ? undefined : tone(signal)}>{value}</dd>
      {detail && <small>{detail}</small>}
    </div>
  );
}
export function Amount({
  name,
  value,
  total = false,
  signal = false
}: {
  name: string;
  value: number;
  total?: boolean;
  signal?: boolean;
}) {
  return (
    <div className={total ? s.total : undefined}>
      <dt>{name}</dt>
      <dd data-tone={signal ? tone(value) : undefined}>
        {formatRub(Math.abs(value) < 0.005 ? 0 : value, 2)}
      </dd>
    </div>
  );
}
export function Coverage({
  missing,
  estimate,
  current
}: {
  missing: number;
  estimate: number;
  current: boolean;
}) {
  return (
    <div className={missing > 0 ? s.warning : s.note}>
      {current
        ? "Текущие цены применены к сохранённому составу заказов и актуальным техкартам кассовых позиций."
        : estimate > 0
          ? `Оценка для операций на ${formatRub(estimate, 2)}. Для них нет точной цены на дату продажи. Остальные известные затраты зафиксированы.`
          : "Себестоимость по сохранённым ценам на дату продажи."}
      {missing > 0 &&
        ` Строк без подтверждённой себестоимости — ${formatNumber(missing)}. Итог предварительный.`}
    </div>
  );
}
