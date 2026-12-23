import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Printer, Utensils } from "lucide-react";
import { getPreparation } from "@/app/admin/reservations/actions";
import { clock, displayDate, durationLabel, plural, type Board, type Reservation } from "@/lib/reservations/model";
import { dailyPreorders, type Need } from "@/lib/reservations/preparation";
import { tableText } from "./Controls";
import s from "./Reservation.module.css";

const units: Record<string, string> = { g: "г", ml: "мл", pcs: "шт.", kg: "кг", l: "л" };
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
function measure(n: number, unit: string) {
  if (unit === "g" && n >= 1000) return number.format(n / 1000) + " кг";
  if (unit === "ml" && n >= 1000) return number.format(n / 1000) + " л";
  return number.format(n) + " " + (units[unit] ?? unit);
}
function shortageText(item: Need) {
  if (item.shortage === null) return "Нет остатка в учёте";
  if (!item.shortage) return "Хватает";
  const n = item.batches;
  const time = item.minutes ? " · " + durationLabel(item.minutes) : "";
  const extra = n ? " · " + n + " " + plural(n, ["партия", "партии", "партий"]) + time :
    item.packs ? " · " + item.packs + " уп." : "";
  return "Не хватает " + measure(item.shortage, item.unit) + extra;
}

export function Preparation({ board, manage, open }: { board: Board; manage: boolean; open: (b: Reservation) => void }) {
  const { day, location, bookings } = board;
  const { visits, dishes } = useMemo(() => dailyPreorders(bookings, day, location.timezone), [bookings, day, location.timezone]);
  const [report, setReport] = useState<Awaited<ReturnType<typeof getPreparation>>>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!manage || !dishes.length) return;
    let active = true;
    getPreparation(location.id, day).then(result => {
      if (active) setReport(result);
    }).catch(() => {
      if (active) setReport({ ok: false, message: "Не удалось сверить остатки склада." });
    });
    return () => { active = false; };
  }, [dishes, location.id, day, manage, retry]);
  return (
    <section className={s.prep}>
      <header>
        <div>
          <h2>Предзаказы на {displayDate(day)}</h2>
          <p className={s.muted}>{location.name} · Все залы · Подтверждённые брони и гости за столами</p>
        </div>
        {!!visits.length && <button type="button" className={s.secondary} onClick={() => window.print()}><Printer />Лист для кухни</button>}
      </header>
      {!visits.length ? <div className={s.noVisits}>
        <Utensils /><strong>На этот день нет предзаказов</strong><span>Добавьте блюда в бронь и подтвердите её.</span>
      </div> : <>
        <div className={s.prepGrid}>
          <section>
            <h3>К приходу гостей</h3>
            {visits.map(b => <button type="button" key={b.id} onClick={() => open(b)}>
              <strong>{clock(b.start, location.timezone)}</strong>
              <span><strong>{board.rooms.find(r => r.id === b.roomId)?.name} · {tableText(b)}</strong>
                {b.preorder.map(d => <span key={d.id}>{d.name} × {d.quantity}</span>)}
              </span>
              <ChevronRight />
            </button>)}
          </section>
          <section>
            <h3>Всего по блюдам</h3>
            {dishes.map(d => <p key={d.id}><span>{d.name}</span><strong>{d.quantity} шт.</strong></p>)}
          </section>
        </div>
        {manage && <section className={s.supplies}>
          <h3>Проверка запасов</h3>
          <p className={s.muted}>Расход по действующим техкартам с учётом потерь. Из общего остатка вычтены резервы. Эта сверка ничего не списывает.</p>
          {!report ? <p role="status" className={s.muted}>Сверяем со складом…</p> : report.ok ? <>
            {report.data.missing.length > 0 && <p className={s.warning}>Неполный расчёт. Проверьте состав блюд «{report.data.missing.join("», «")}».</p>}
            <div className={s.materials}>
              {report.data.needs.map(item => <div key={item.name + item.unit}>
                <strong>{item.name}</strong>
                <span>Нужно {measure(item.quantity, item.unit)}</span>
                <span>Есть {item.available === null ? "—" : measure(item.available, item.unit)}</span>
                <span data-short={item.shortage !== 0}>{shortageText(item)}</span>
              </div>)}
            </div>
          </> : <div className={s.error} role="alert">{report.message} <button type="button" onClick={() => setRetry(x => x + 1)}>Повторить</button></div>}
        </section>}
      </>}
    </section>
  );
}
