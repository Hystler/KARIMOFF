"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Armchair, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, LayoutGrid, List, MapPin, Pencil, Plus, RefreshCw, Users, Utensils, X } from "lucide-react";
import { getBoard, saveChange } from "@/app/admin/reservations/actions";
import { addCalendarDays } from "@/lib/analytics/periods";
import type { OrderLocation } from "@/lib/order-flow/types";
import {
  at, clock, dayBounds, dayKey, displayDate, MINUTE, newRoom, occupiedTables, seats, validDate,
  type Board, type Command, type Reservation, type Room, type Table
} from "@/lib/reservations/model";
import { BookingForm, type StartForm } from "./BookingForm";
import { RoomEditor } from "./RoomEditor";
import { FloorPlan, toneFor } from "./FloorPlan";
import { Visit } from "./Visit";
import { Preparation } from "./Preparation";
import { Agenda, BookingList, Month, Timeline } from "./Schedule";
import s from "./Reservation.module.css";

const views = [
  { id: "floor", name: "Схема зала", icon: LayoutGrid },
  { id: "calendar", name: "Календарь", icon: CalendarDays },
  { id: "list", name: "Список", icon: List },
  { id: "prep", name: "Предзаказы", icon: Utensils }
] as const;
type Tab = typeof views[number]["id"];
type Modal = { kind: "editor"; room: Room } | { kind: "form"; form: StartForm } | { kind: "visit"; booking: Reservation };

function startTime(board: Board, demo: boolean) {
  const local = clock(board.now, board.location.timezone);
  return demo && (local < "11:00" || local > "21:00") ? "18:30" : null;
}

export function ReservationWorkspace({ initial, initialRoom, initialView, initialTime, locations, manage, readOnly, demo }: {
  initialRoom?: string; initialView: Tab; initialTime?: string | null;
  initial: Board; locations: OrderLocation[]; manage: boolean; readOnly: boolean; demo: boolean;
}) {
  const [board, setBoard] = useState(initial);
  const [roomId, setRoomId] = useState(initialRoom ?? initial.rooms[0]?.id ?? "");
  const [time, setTime] = useState<string | null>(() => initialTime === undefined ? startTime(initial, demo) : initialTime);
  const [tab, setTab] = useState<Tab>(initialView);
  const [modal, setModal] = useState<Modal>();
  const [error, setError] = useState("");
  const [problem, setProblem] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const foregroundRequest = useRef<number | null>(null);
  const submitting = useRef(false);
  const { now, day, location, rooms, bookings } = board;
  const zone = location.timezone;
  const today = dayKey(now, zone);
  const live = day === today && time === null;
  const selectedTime = time ?? clock(now, zone);
  const instant = live ? now : at(day, selectedTime, zone);
  const room = rooms.find(r => r.id === roomId) ?? rooms[0];
  const changesAllowed = !readOnly && !loading;
  const canEdit = manage && changesAllowed;
  const visits = bookings.filter(b => b.roomId === room?.id);
  const [from, to] = dayBounds(day, zone);
  const daily = visits.filter(b => (b.start >= from && b.start < to) || (b.start < from && (b.end > from || (b.status === "seated" && day === today))));
  const occupied = occupiedTables(visits, instant, instant + 1, now);
  const free = room?.tables.filter(t => !occupied.has(t.id)) ?? [];
  const actual = new Set([...occupied.values()].filter(b => toneFor(b, instant) === "seated"));
  const seated = [...actual].reduce((sum, b) => sum + (b.arrived ?? 0), 0);
  const freeCount = free.reduce((sum, table) => sum + table.capacity, 0);
  const accessMessage = "Обновить данные не удалось. Проверьте соединение и попробуйте ещё раз.";
  const defaultTime = startTime(board, demo);
  const defaultRoomId = rooms[0]?.id;
  useEffect(() => {
    // Reloads retain context without putting a guest's identity or search text in the URL.
    const params = new URLSearchParams();
    if (location.id !== locations[0].id) params.set("point", location.id);
    if (room && room.id !== defaultRoomId) params.set("room", room.id);
    if (day !== today || !live && time !== defaultTime) params.set("day", day);
    if (time !== defaultTime || day !== today) params.set("time", time ?? "now");
    if (tab !== "floor") params.set("view", tab);
    const search = params.size ? "?" + params.toString() : "";
    if (window.location.search !== search) window.history.replaceState(null, "", window.location.pathname + search);
  }, [location.id, locations, room, defaultRoomId, day, today, time, live, defaultTime, tab]);

  const refresh = useCallback(async (locationId: string, date?: string, silent = false) => {
    if (silent && foregroundRequest.current !== null) return;
    const task = ++request.current;
    if (!silent) {
      foregroundRequest.current = task;
      setLoading(true);
    }
    try {
      const result = await getBoard(locationId, date);
      if (task !== request.current) return;
      if (!result.ok) { setError(result.message); return; }
      setBoard(result.data);
      setError("");
      return result.data;
    } catch {
      if (task === request.current) setError(accessMessage);
    } finally {
      if (foregroundRequest.current === task) {
        foregroundRequest.current = null;
        setLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    if (modal || busy || loading || readOnly) return;
    function tick() {
      if (!document.hidden) void refresh(location.id, live ? undefined : day, true);
    }
    const id = window.setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [location.id, live, day, modal, busy, loading, refresh, readOnly]);
  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => setMessage(""), 3600);
    return () => window.clearTimeout(id);
  }, [message]);

  function chooseDay(date: string) {
    if (!validDate(date) || foregroundRequest.current !== null) return;
    if (date !== today && time === null) setTime("18:00");
    if (date.slice(0, 7) === day.slice(0, 7)) {
      ++request.current;
      setBoard({ ...board, day: date });
    } else void refresh(location.id, date);
  }
  function show(next?: Modal) {
    if (foregroundRequest.current === null) ++request.current;
    setProblem("");
    setModal(next);
  }
  function open(booking: Reservation) {
    if (foregroundRequest.current === null) show({ kind: "visit", booking });
  }
  async function create(table?: Table, start = instant, walkIn = false) {
    if (!changesAllowed || !room) return;
    if (start < now - MINUTE && !walkIn) {
      setMessage("Это время уже прошло. Выберите будущую дату или нажмите «Сейчас».");
      return;
    }
    const suggested = walkIn ? now : start <= now ? Math.ceil((now + MINUTE) / (15 * MINUTE)) * 15 * MINUTE : start;
    const date = dayKey(suggested, zone);
    if (date.slice(0, 7) !== day.slice(0, 7) && !(await refresh(location.id, date))) return;
    show({ kind: "form", form: { table, instant: suggested, walkIn } });
  }
  function editor(existing?: Room) {
    if (!canEdit) return;
    show({ kind: "editor", room: existing ?? newRoom(rooms.length ? "Зал " + (rooms.length + 1) : "Основной зал") });
  }
  async function save(command: Command, success: string) {
    if (!changesAllowed || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setProblem("");
    try {
      const result = await saveChange(location.id, command);
      if (!result.ok) {
        setProblem(result.message);
        // The form can be several months ahead of the floor the employee opened it from.
        const requested = command.kind === "reserve" && validDate(command.booking.day) ? command.booking.day : day;
        await refresh(location.id, requested, true);
        return;
      }
      const { roomId: updatedRoom, day: date } = result.data;
      const next = await refresh(location.id, date ?? day);
      if (next) {
        setRoomId(command.kind === "archive" ? next.rooms[0]?.id ?? "" : updatedRoom);
        if (command.kind === "reserve") setTime(command.booking.status === "seated" ? null : command.booking.time);
        if (command.kind === "transition" && (command.to === "finished" || command.to === "seated")) {
          setTime(null);
          const currentDay = dayKey(next.now, zone);
          if (currentDay !== next.day) await refresh(location.id, currentDay);
        }
        if (command.kind === "layout") setTab("floor");
      }
      setModal(undefined);
      setMessage(success);
    } catch {
      setProblem("Связь прервалась. Проверьте список броней перед повторным сохранением.");
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }
  const dialog = { close: () => show(), submit: save, busy, error: problem, clearError: () => setProblem("") };
  const roomHeader = room && (
    <div className={s.boardHeader}>
      <div className={s.rooms}>
        {rooms.map(r => <button type="button" key={r.id} aria-pressed={r.id === room.id} onClick={() => setRoomId(r.id)}>{r.name}</button>)}
        {canEdit && <button type="button" className={s.addRoom} aria-label="Добавить зал" title="Добавить зал" onClick={() => editor()}><Plus /></button>}
      </div>
      {canEdit && <button type="button" className={s.editRoom} aria-label="Редактировать зал" onClick={() => editor(room)}><Pencil /><span>Редактировать зал</span></button>}
    </div>
  );
  return (
    <main className={`admin-content ${s.workspace}`}>
      <header className={s.heading}>
        <div className={s.title}>
          <h1>Зал и брони</h1>
          <label className={s.location}><MapPin />
            {locations.length > 1 ?
              <select aria-label="Точка" disabled={loading} value={location.id}
                onChange={async e => {
                  const next = await refresh(e.target.value, day);
                  if (next) setRoomId(next.rooms[0]?.id ?? "");
                }}>
                {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select> : location.name}
          </label>
        </div>
        {room && !readOnly && <div className={s.actions}>
          <button type="button" className={s.secondary} disabled={loading} onClick={() => create(undefined, now, true)}><Armchair />Посадить сейчас</button>
          <button type="button" className={s.primary} disabled={loading}
            onClick={() => create(undefined, instant < now ? now : instant)}><Plus />Новая бронь</button>
        </div>}
      </header>
      {readOnly && <div className={s.warning}>Режим просмотра. Изменения отключены.</div>}
      {!!error && <div role="alert" className={s.error}>{error} <button type="button" onClick={() => void refresh(location.id, day)}><RefreshCw />Обновить</button></div>}
      {!room ? <section className={s.noRoom}>
        <LayoutGrid /><h2>Здесь будет схема зала</h2>
        {canEdit ? <>
          <p>Начните с готовой расстановки. Названия, количество мест и положение каждого стола можно изменить.</p>
          <button type="button" className={s.primary} onClick={() => editor()}><Plus />Создать зал</button>
        </> : <p>Зал пока не настроен. Схему может добавить владелец или администратор.</p>}
      </section> : <>
        <div className={s.toolbar}>
          <nav className={s.tabs} aria-label="Вид бронирований">
            {views.map(({ id, name, icon: Icon }) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon />{name}</button>)}
          </nav>
          <div className={s.dateActions}>
            <div className={s.dateField}>
              <button type="button" aria-label="Предыдущий день" disabled={loading} onClick={() => chooseDay(addCalendarDays(day, -1))}><ChevronLeft /></button>
              <label><CalendarDays />{today === day ? "Сегодня" : displayDate(day, { day: "numeric", month: "short" })}
                <input type="date" aria-label="Дата на схеме" min="2000-01-01" max="2099-12-31" value={day} disabled={loading}
                  onClick={e => { if (e.currentTarget.showPicker) e.currentTarget.showPicker(); }} onChange={e => chooseDay(e.target.value)} />
              </label>
              <button type="button" aria-label="Следующий день" disabled={loading} onClick={() => chooseDay(addCalendarDays(day, 1))}><ChevronRight /></button>
            </div>
            {tab === "floor" && <label className={s.timeField}><Clock3 />
              <input aria-label="Время на схеме" type="time" value={selectedTime} onChange={e => setTime(e.target.value || null)} />
            </label>}
            <button type="button" className={s.live} data-live={live} disabled={loading} onClick={() => { setTime(null); void refresh(location.id); }}>
              {live && <i />}Сейчас
            </button>
          </div>
        </div>
        <div className={s.work} aria-busy={loading} inert={loading}>
          {tab === "list" && roomHeader}
          {tab === "prep" ? <Preparation key={location.id + day} board={board} manage={manage} open={open} /> :
            tab === "list" ? <BookingList board={board} bookings={visits} open={open} /> : <div className={s.split}>
            <section className={s.stage} aria-label={room.name}>
              {roomHeader}
              {tab === "calendar" ? <Month board={board} bookings={visits} chooseDay={chooseDay} /> :
                <>
                  <div className={s.occupancy}>
                    <span>Свободно столов <strong>{free.length} из {room.tables.length}</strong></span>
                    <span><Armchair />{seats(freeCount)}</span>
                    <span><Users />За столами {seated}</span>
                  </div>
                  <FloorPlan room={room} bookings={visits} instant={instant} now={now} zone={zone}
                    onTable={(t, b) => { if (b) open(b); else create(t); }} />
                </>}
            </section>
            <Agenda bookings={daily} board={board} open={open} instant={instant} key={day + room.id} />
          </div>}
        </div>
        {tab === "calendar" && <Timeline board={board} room={room} bookings={visits} create={create} open={open} readOnly={readOnly} loading={loading} />}
      </>}
      {!modal && message && <div className={s.toast} role="status"><Check />{message}<button type="button" onClick={() => setMessage("")} aria-label="Скрыть сообщение"><X /></button></div>}
      {modal?.kind === "editor" && <RoomEditor initial={modal.room} zone={zone} {...dialog} />}
      {modal?.kind === "form" && <BookingForm form={modal.form} board={board} room={room} {...dialog} />}
      {modal?.kind === "visit" && <Visit demo={demo} booking={modal.booking} board={board} {...dialog} readOnly={readOnly}
        edit={() => show({ kind: "form", form: { existing: modal.booking, instant } })} />}
    </main>
  );
}
