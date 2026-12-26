import { useState } from "react";
import { Armchair, Check, Clock3, Pencil, Phone, UserRoundCheck, Utensils } from "lucide-react";
import { clock, displayDate, dayKey, isOpen, MINUTE, people, sourceLabel, type Reservation, type Board } from "@/lib/reservations/model";
import { Badge, Counter, Dialog, rangeText, rub, tableText, type DialogProps } from "./Controls";
import s from "./Reservation.module.css";

type Confirm = "finished" | "no_show" | "cancelled" | "seated";
const confirmCopy = {
  finished: ["Завершить визит?", "Завершить", "Визит завершён"],
  no_show: ["Гости не пришли?", "Отметить неявку", "Неявка отмечена"],
  cancelled: ["Отменить бронь?", "Отменить бронь", "Бронь отменена"],
  seated: ["Сколько гостей пришло?", "Посадить", "Гости за столом"]
};

export function Visit({ demo, booking: b, board, close, busy, error, submit, edit, readOnly }: DialogProps & {
  demo: boolean; booking: Reservation; board: Board; edit: () => void; readOnly: boolean;
}) {
  const [confirm, setConfirm] = useState<Confirm>();
  const [arrived, setArrived] = useState(b.guests);
  const zone = board.location.timezone;
  const room = board.rooms.find(r => r.id === b.roomId);
  const active = isOpen(b.status) && !readOnly;
  const canSeat = (b.status === "pending" || b.status === "confirmed") && b.start <= board.now + 90 * MINUTE && b.end > board.now;
  const total = b.preorder.reduce((n, l) => n + l.price * l.quantity, 0);
  const base = { kind: "transition" as const, id: b.id, version: b.version };
  if (confirm) {
    const [title, action, success] = confirmCopy[confirm];
    return (
      <Dialog key={confirm} title={title} close={() => setConfirm(undefined)} error={error} busy={busy} size="small"
        onSubmit={() => submit({ ...base, to: confirm, arrived: confirm === "seated" ? arrived : undefined }, success)}
        footer={<>
          <button type="button" className={s.secondary} disabled={busy} onClick={() => setConfirm(undefined)}>Назад</button>
          <button type="submit" className={confirm === "cancelled" || confirm === "no_show" ? s.danger : s.primary} disabled={busy}>{busy ? "Сохраняем…" : action}</button>
        </>}>
        <div className={s.confirm}>
          <strong>{b.guestName} · {tableText(b)}</strong>
          {confirm === "seated" ? <Counter value={arrived} set={setArrived} label="Пришли" />
          : <p>{confirm === "finished" ? (b.cleanup ? "После визита на уборку отводится " + b.cleanup + " мин." : "Стол освободится сразу.") :
            "Запись останется в истории." + (b.tableIds.length ? " Стол освободится." : "")}</p>}
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog key="visit" title={b.guestName} close={close} error={error} busy={busy}
      footer={active ? <>
        {b.status !== "seated" && <button type="button" disabled={busy} className={s.linkDanger} onClick={() => setConfirm("cancelled")}>Отменить бронь</button>}
        <span className={s.spacer} />
        <button type="button" disabled={busy} className={s.secondary} onClick={edit}><Pencil />{b.status === "waiting" ? "Выбрать стол" : "Изменить"}</button>
        {b.status === "pending" && b.end > board.now &&
          <button type="button" className={s.secondary} disabled={busy} onClick={() => submit({ ...base, to: "confirmed" }, "Бронь подтверждена")}><Check />Подтвердить</button>}
        {canSeat && <button type="button" className={s.primary} disabled={busy} onClick={() => setConfirm("seated")}><Armchair />Посадить</button>}
        {demo && b.status === "seated" && (
          <a className={s.primary} href={`/pos?location=${board.location.id}&visit=${b.id}`}>Счёт стола</a>
        )}
        {b.status === "seated" && <button type="button" className={s.primary} disabled={busy} onClick={() => setConfirm("finished")}><UserRoundCheck />Завершить визит</button>}
      </> : undefined}>
      <div className={s.visit}>
        <div className={s.inline}><Badge status={b.status} /><span>{sourceLabel[b.source]}</span></div>
        <div><h3>{displayDate(dayKey(b.start, zone))} · {rangeText(b, zone)}</h3>
          <p>{room?.name} · {tableText(b)} · {people(b.guests)}{b.children ? ", детей " + b.children : ""}</p></div>
        {b.phone && <a className={s.textButton} href={"tel:" + b.phone}><Phone />{b.phone}</a>}
        {b.seatedAt && <p>Пришли в {clock(b.seatedAt, zone)} · {people(b.arrived ?? b.guests)}{b.finishedAt && " · Ушли в " + clock(b.finishedAt, zone)}</p>}
        {b.occupiedUntil && b.cleanup > 0 && <p className={s.inline}><Clock3 />С учётом уборки до {clock(b.occupiedUntil, zone)}{dayKey(b.occupiedUntil, zone) !== dayKey(b.start, zone) ? " следующего дня" : ""}</p>}
        {b.note && <div className={s.note}><strong>Пожелания и заметки</strong><p>{b.note}</p></div>}
        {b.preorder.length > 0 && <div className={s.order}>
          <h3><Utensils />Предзаказ</h3>
          {b.preorder.map(l => <p key={l.id}><span>{l.name} × {l.quantity}</span><strong>{rub.format(l.price * l.quantity)}</strong></p>)}
          <p><strong>Итого</strong><strong>{rub.format(total)}</strong></p>
        </div>}
        {active && (b.status === "confirmed" || b.status === "pending") && b.start <= board.now &&
          <button type="button" className={s.textButton} disabled={busy} onClick={() => setConfirm("no_show")}>Гости не пришли</button>}
      </div>
    </Dialog>
  );
}
