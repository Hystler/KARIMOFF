import { useEffect, useId, useRef, type ReactNode } from "react";
import { Minus, Plus, X } from "lucide-react";
import { clock, dayKey, statusLabel, type Command, type Reservation, type Status } from "@/lib/reservations/model";
import s from "./Reservation.module.css";

export type Submit = (command: Command, message: string) => void;
export type DialogProps = { busy: boolean; error: string; clearError: () => void; close: () => void; submit: Submit };

export function Dialog({ title, children, footer, error, busy, close, size = "normal", onSubmit }: {
  title: string; children: ReactNode; footer?: ReactNode; error?: string; busy?: boolean;
  close: () => void; size?: "normal" | "wide" | "small"; onSubmit?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog className={s.dialog} ref={ref} data-size={size} aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); if (!busy) close(); }}
      onClick={e => { if (!busy && !onSubmit && e.target === e.currentTarget) close(); }}>
      <form onSubmit={e => { e.preventDefault(); if (!busy) onSubmit?.(); }}>
        <header className={s.dialogHeader}>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className={s.icon} aria-label="Закрыть окно" disabled={busy} onClick={close}><X /></button>
        </header>
        <div className={s.dialogBody}>{children}</div>
        {error && <div role="alert" className={s.error}>{error}</div>}
        {footer && <footer className={s.dialogFooter}>{footer}</footer>}
      </form>
    </dialog>
  );
}

export function Counter({ label, value, set, min = 1, max = 200 }: {
  label: string; value: number; set: (v: number) => void; min?: number; max?: number
}) {
  return (
    <div className={s.counter}>
      <button type="button" aria-label={"Уменьшить · " + label} disabled={value <= min} onClick={() => set(Math.max(min, value - 1))}><Minus /></button>
      <input type="number" aria-label={label} required min={min} max={max} value={value || (min === 0 ? 0 : "")} inputMode="numeric"
        onChange={e => set(Math.max(0, Math.min(max, Math.floor(Number(e.target.value)))))} onBlur={() => { if (value < min) set(min); }} />
      <button type="button" aria-label={"Увеличить · " + label} disabled={value >= max} onClick={() => set(value + 1)}><Plus /></button>
    </div>
  );
}

export function Badge({ status }: { status: Status }) {
  return <span className={s.badge} data-status={status}>{statusLabel[status]}</span>;
}
export function rangeText(b: Pick<Reservation, "start" | "end">, zone: string) {
  return clock(b.start, zone) + "–" + clock(b.end, zone) + (dayKey(b.start, zone) === dayKey(b.end, zone) ? "" : " (+1)");
}
export function tableText(b: Reservation) {
  return b.labels.length ? (b.labels.length > 1 ? "Столы " : "Стол ") + b.labels.join(", ") : "Без стола";
}
export const rub = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2, minimumFractionDigits: 0 });
