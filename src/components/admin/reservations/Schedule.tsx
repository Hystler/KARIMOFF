import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Search, Users, Utensils, X } from "lucide-react";
import { addCalendarDays, addCalendarMonths } from "@/lib/analytics/periods";
import {
  at, calendarDays, clock, dayBounds, dayKey, displayDate, MINUTE, people, plural, statuses, statusLabel,
  type Board, type Reservation, type Room, type Table
} from "@/lib/reservations/model";
import { Badge, rangeText, tableText } from "./Controls";
import { toneFor } from "./FloorPlan";
import s from "./Reservation.module.css";

export const dayTitle = (day: string, today: string) =>
  (day === today ? "Сегодня, " : day === addCalendarDays(today, 1) ? "Завтра, " : "") + displayDate(day);
export const activeVisit = (b: Reservation) => b.status !== "cancelled" && b.status !== "no_show";
export const bookingsText = (n: number) => n + " " + plural(n, ["бронь", "брони", "броней"]);
type Open = (b: Reservation) => void;
type ScheduleProps = { board: Board; bookings: Reservation[]; chooseDay: (day: string) => void };

function normalizeTableSearch(value: string) {
  return value.toLowerCase().trim().replace(/\s+/g, " ")
    .replace(/^столы?(?=\s|[№#\d])\s*/, "")
    .replace(/^[№#]\s*/, "")
    .replace(/^0+(?=\d+$)/, "");
}

export function Month({ board, bookings, chooseDay, compact = false }: ScheduleProps & { compact?: boolean }) {
  const { day, location: { timezone: zone } } = board;
  const today = dayKey(board.now, zone);
  const byDay = useMemo(() => {
    const map = new Map<string, { count: number; guests: number; waiting: number }>();
    for (const b of bookings) {
      if (!activeVisit(b)) continue;
      const key = dayKey(b.start, zone);
      const data = map.get(key) ?? { count: 0, guests: 0, waiting: 0 };
      if (b.status === "waiting") data.waiting++;
      else { data.count++; data.guests += b.guests; }
      map.set(key, data);
    }
    return map;
  }, [bookings, zone]);
  return <div className={s.month} data-compact={compact}>
    <div className={s.monthHead}>
      <button type="button" aria-label="Предыдущий месяц" className={s.icon} onClick={() => chooseDay(addCalendarMonths(day, -1))}><ChevronLeft /></button>
      <h2>{displayDate(day, { month: "long", year: "numeric" }).replace(" г.", "")}</h2>
      <button type="button" aria-label="Следующий месяц" className={s.icon} onClick={() => chooseDay(addCalendarMonths(day, 1))}><ChevronRight /></button>
    </div>
    <div className={s.monthGrid}>
      {["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map(d => <span key={d}>{d}</span>)}
      {calendarDays(day).map(date => {
        const data = byDay.get(date);
        const label = displayDate(date) + (data ? ", " + bookingsText(data.count) + ", " + people(data.guests) + (data.waiting ? ", в ожидании " + data.waiting : "") : ", нет броней");
        return <button key={date} type="button" aria-pressed={date === day} aria-label={label} title={label}
          data-outside={date.slice(0, 7) !== day.slice(0, 7)} aria-current={date === today ? "date" : undefined} onClick={() => chooseDay(date)}>
          <span>{Number(date.slice(-2))}</span>
          {data && (compact ? <i /> : <><strong>{data.count}<span> {plural(data.count, ["бронь","брони","броней"])}</span></strong>
            <small>{people(data.guests)}</small>{data.waiting > 0 && <i title={"Ожидают " + data.waiting} />}</>)}
        </button>;
      })}
    </div>
  </div>;
}

export function Agenda({ bookings, board, open, instant }: { bookings: Reservation[]; board: Board; open: Open; instant: number }) {
  const [waitingOnly, setWaitingOnly] = useState(false);
  const zone = board.location.timezone;
  const active = bookings.filter(activeVisit);
  const waiting = active.filter(b => b.status === "waiting");
  const upcoming: Reservation[] = [];
  const earlier: Reservation[] = [];
  for (const b of active) {
    if (b.status === "waiting") continue;
    if ((b.finishedAt ?? b.end) > instant || (b.status === "seated" && instant <= board.now)) upcoming.push(b);
    else earlier.push(b);
  }
  const groups = (waitingOnly ? [{ title: "В ожидании", rows: waiting }] : [
    { title: "На " + clock(instant, zone) + " и позже", rows: upcoming },
    { title: "Ранее", rows: earlier }
  ]).filter(group => group.rows.length);
  return <section className={s.agenda} aria-label="Визиты за день">
    <div className={s.agendaHead}>
      <div><h2>{dayTitle(board.day, dayKey(board.now, zone))}</h2>
        <p>{bookingsText(active.length - waiting.length)} · {people(active.reduce((sum, r) => sum + (r.status === "waiting" ? 0 : r.arrived ?? r.guests), 0))}</p>
      </div>
      {(waiting.length > 0 || waitingOnly) && <button type="button" aria-pressed={waitingOnly} className={s.waitButton} onClick={() => setWaitingOnly(!waitingOnly)}
        title="Лист ожидания" aria-label="Лист ожидания"><Clock3 />{waiting.length}</button>}
    </div>
    <div className={s.agendaRows}>
      {waitingOnly && <button className={s.textButton} type="button" onClick={() => setWaitingOnly(false)}>Лист ожидания <X /></button>}
      {groups.map(group => <div key={group.title}>
        {!waitingOnly && <h3 className={s.dayGroup}>{group.title}</h3>}
        {group.rows.map(b => <button type="button" className={s.agendaRow} onClick={() => open(b)} key={b.id}>
        <span className={s.times}><strong>{clock(b.start, zone)}</strong><small>{clock(b.end, zone)}{dayKey(b.start, zone) !== dayKey(b.end, zone) ? " +1" : ""}</small></span>
        <span className={s.agendaGuest}>
          <strong>{b.guestName}{b.preorder.length > 0 && <Utensils aria-label="Есть предзаказ" />}</strong>
          <small>{tableText(b)} · {people(b.arrived ?? b.guests)}</small>
          <Badge status={b.status} />
        </span>
        <ChevronRight />
        </button>)}
      </div>)}
      {!groups.length && <div className={s.noVisits}><CalendarDays /><strong>{waitingOnly ? "Никто не ожидает" : "Броней пока нет"}</strong>
        {!waitingOnly && <span>Выберите стол на схеме или создайте бронь.</span>}</div>}
    </div>
  </section>;
}

export function BookingList({ board, bookings, open }: { board: Board; bookings: Reservation[]; open: Open }) {
  const [filter, setFilter] = useState("");
  const [month, setMonth] = useState(false);
  const [query, setQuery] = useState("");
  const zone = board.location.timezone;
  const search = query.toLowerCase().trim().replace(/\s+/g, " ");
  const digits = /^[+\d\s().-]+$/.test(search) ? search.replace(/\D/g, "") : "";
  const tableSearch = normalizeTableSearch(search);
  const rows = bookings.filter(b => {
    const key = dayKey(b.start, zone);
    return (month ? key.startsWith(board.day.slice(0, 7)) : key === board.day) &&
      (!filter || b.status === filter) && (!search || b.guestName.toLowerCase().includes(search) ||
        (digits && b.phone.includes(digits)) || tableText(b).toLowerCase() === search ||
        (tableSearch && b.labels.some(label => normalizeTableSearch(label) === tableSearch)));
  });
  return <section className={s.list}>
    <div className={s.listFilters}>
      <label className={s.search}><Search /><input type="search" aria-label="Поиск броней" placeholder="Имя, телефон или стол" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <select aria-label="Период списка" value={month ? "month" : "day"} onChange={e => setMonth(e.target.value === "month")}>
        <option value="day">За день</option><option value="month">За месяц</option>
      </select>
      <select aria-label="Статус в списке" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">Все статусы</option>{statuses.map(v => <option key={v} value={v}>{statusLabel[v]}</option>)}
      </select>
    </div>
    {rows.map(b => <button className={s.listRow} type="button" key={b.id} onClick={() => open(b)}>
      <span><strong>{rangeText(b, zone)}</strong><small>{displayDate(dayKey(b.start, zone))}</small></span>
      <span><strong>{b.guestName}</strong><small>{b.phone || "Без телефона"}</small></span>
      <span className={s.inline}><Users />{b.arrived ?? b.guests}</span><span>{tableText(b)}</span>
      <Badge status={b.status} /><ChevronRight />
    </button>)}
    {!rows.length && <p className={s.empty}>{query || filter ? "По этим условиям броней нет." : "За выбранный период нет записей."}</p>}
  </section>;
}

export function Timeline({ board, bookings, room, open, create, readOnly, loading }: {
  board: Board; bookings: Reservation[]; room: Room; open: Open; create: (table: Table, instant: number) => void; readOnly: boolean; loading: boolean;
}) {
  const zone = board.location.timezone;
  const [from, to] = dayBounds(board.day, zone);
  const intervals = bookings.filter(b => b.occupiedFrom !== null && b.occupiedUntil !== null && b.occupiedFrom < to && b.occupiedUntil > from);
  const first = Math.max(from, Math.min(at(board.day, "10:00", zone), ...intervals.map(b => Math.floor((b.occupiedFrom! - from) / (60 * MINUTE)) * 60 * MINUTE + from)));
  const last = Math.min(to, Math.max(at(board.day, "22:00", zone), ...intervals.map(b => Math.ceil((b.occupiedUntil! - from) / (60 * MINUTE)) * 60 * MINUTE + from)));
  const hours = Array.from({ length: Math.round((last - first) / (60 * MINUTE)) }, (_, i) => first + i * 60 * MINUTE);
  const percent = (n: number) => Math.max(0, Math.min(100, (n - first) / (last - first) * 100));
  return <section className={s.timeline} aria-busy={loading} inert={loading}>
    <h2>Расписание столов</h2>
    <div className={s.timelineScroll} tabIndex={0} role="region" aria-label="Расписание столов">
      <div style={{ minWidth: hours.length * 76 + 84 }}>
        <div className={s.track}><span>Стол</span><div>{hours.map(t => <span key={t}>{clock(t, zone)}</span>)}</div></div>
        {room.tables.map(table => {
          const assigned = intervals.filter(b => b.tableIds.includes(table.id));
          return <div key={table.id} className={s.track}>
            <span>{table.label}<small>{table.capacity} м.</small></span>
            <div>
              {hours.map(t => <button type="button" key={t} className={s.freeHour}
                disabled={readOnly || loading || t < board.now || assigned.some(b => b.occupiedFrom! <= t && b.occupiedUntil! > t)}
                aria-label={"Стол " + table.label + " в " + clock(t, zone)} title={clock(t, zone)}
                onClick={() => create(table, t)} />)}
              {assigned.map(b => <button type="button" key={b.id} data-tone={toneFor(b, b.seatedAt ?? b.start)}
                className={s.bar} title={rangeText(b, zone) + " · " + b.guestName}
                disabled={loading}
                style={{ left: percent(b.occupiedFrom!) + "%", width: percent(b.occupiedUntil!) - percent(b.occupiedFrom!) + "%" }}
                onClick={() => open(b)}>{clock(b.start, zone)} · {b.guestName}</button>)}
            </div>
          </div>;
        })}
      </div>
    </div>
  </section>;
}
