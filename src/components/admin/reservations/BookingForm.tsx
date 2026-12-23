import { useRef, useState } from "react";
import { AlertTriangle, Check, ChevronDown, Clock3, Plus, MessageSquare, Search, Utensils, X } from "lucide-react";
import { getBoard } from "@/app/admin/reservations/actions";
import {
  at, availableAt, clock, dayKey, displayDate, durationLabel, MINUTE, occupiedTables, phoneNumber,
  seats, sourceLabel, sources, statusLabel, validDate,
  type Board, type Dish, type Line, type Reservation, type ReservationDraft, type Room, type Table
} from "@/lib/reservations/model";
import { Counter, Dialog, rangeText, rub, type DialogProps } from "./Controls";
import s from "./Reservation.module.css";

export type StartForm = { existing?: Reservation; table?: Table; instant: number; walkIn?: boolean };

function initialDraft({ existing: b, table, instant, walkIn }: StartForm, board: Board, room: Room): ReservationDraft {
  const zone = board.location.timezone;
  const start = b?.start ?? (walkIn ? board.now : instant);
  return {
    id: b?.id, version: b?.version, roomId: b?.roomId ?? room.id,
    source: b?.source ?? (walkIn ? "walk_in" : "visit"),
    guestName: b?.guestName ?? (walkIn ? "Гости без брони" : ""),
    phone: b?.phone ?? "", guests: b?.guests ?? Math.min(2, table?.capacity ?? 2), children: b?.children ?? 0,
    note: b?.note ?? "", tableIds: b?.tableIds ?? (table ? [table.id] : []),
    day: dayKey(start, zone), time: clock(start, zone), duration: b ? Math.round((b.end - b.start) / MINUTE) : 120,
    status: b && (b.status === "waiting" || b.status === "pending" || b.status === "seated") ? b.status : walkIn ? "seated" : "confirmed",
    arrived: b?.arrived ?? (walkIn ? 2 : null),
    preorder: b?.preorder.map(({ id, quantity }) => ({ id, quantity })) ?? []
  };
}

function MenuPicker({ dishes, lines, change }: {
  dishes: Dish[]; lines: Line[]; change: (lines: Line[]) => void;
}) {
  const [search, setSearch] = useState("");
  const matches = dishes.filter(d => !lines.some(l => l.id === d.id) && d.name.toLowerCase().includes(search.toLowerCase().trim()));
  const total = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  return (
    <details className={s.details}>
      <summary><Utensils />Предзаказ{lines.length ? " · " + rub.format(total) : ""}<ChevronDown /></summary>
      <div className={s.dishList}>
        {lines.map(line => (
          <div className={s.dish} key={line.id}>
            <span>{line.name}<small>{rub.format(line.price * line.quantity)}</small></span>
            <Counter label={line.name} value={line.quantity} set={quantity => change(lines.map(l => l.id === line.id ? { ...l, quantity } : l))} />
            <button type="button" className={s.icon} aria-label={"Убрать " + line.name} onClick={() => change(lines.filter(l => l.id !== line.id))}><X /></button>
          </div>
        ))}
        <label className={s.search}><Search /><input aria-label="Поиск по меню" placeholder="Найти блюдо" value={search}
          onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} onChange={e => setSearch(e.target.value)} /></label>
        <div className={s.dishResults}>
          {matches.map(d => <button key={d.id} type="button" onClick={() => { change([...lines, { ...d, quantity: 1 }]); setSearch(""); }}>
            <span>{d.name}</span><span>{rub.format(d.price)}</span><Plus />
          </button>)}
          {!matches.length && <p className={s.muted}>{search ? "Совпадений нет" : "Нет доступных блюд"}</p>}
        </div>
        <p className={s.hint}>Состав сохраняется в брони. Заказ на кухню и чек не создаются.</p>
      </div>
    </details>
  );
}

export function BookingForm({ board, room, form, close, error, clearError, busy, submit }: DialogProps & {
  board: Board; room: Room; form: StartForm;
}) {
  const [draft, setDraft] = useState(() => initialDraft(form, board, room));
  const [otherMonth, setOtherMonth] = useState<Board>();
  const [pending, setPending] = useState(false);
  const [dateError, setDateError] = useState("");
  const [problem, setProblem] = useState("");
  const sequence = useRef(0);
  const { existing: old, walkIn } = form;
  const [details, setDetails] = useState(Boolean(old?.children || old?.note));
  const zone = board.location.timezone;
  const today = dayKey(board.now, zone);
  const seated = draft.status === "seated";
  const waiting = draft.status === "waiting";
  const data = otherMonth && draft.day.slice(0, 7) !== board.day.slice(0, 7) &&
    draft.day.slice(0, 7) === otherMonth.day.slice(0, 7) ? otherMonth : board;
  const current = data.rooms.find(r => r.id === draft.roomId) ?? room;
  const scheduled = validDate(draft.day) && !!draft.time;
  const start = seated ? old?.start ?? Math.floor(data.now / MINUTE) * MINUTE : scheduled ? at(draft.day, draft.time, zone) : data.now;
  const end = start + draft.duration * MINUTE;
  const cleanup = old && old.roomId === current.id && start === old.start ? old.cleanup : current.cleanup;
  const until = end + cleanup * MINUTE;
  const past = (start < data.now - MINUTE && start !== old?.start) || end <= data.now;
  const blocked = occupiedTables(data.bookings, Math.min(start, old?.seatedAt ?? start), until, data.now, draft.id);
  const picked = current.tables.filter(t => draft.tableIds.includes(t.id));
  const capacity = picked.reduce((n, t) => n + t.capacity, 0);
  const party = Math.max(draft.guests, draft.arrived ?? 0);
  const conflict = picked.find(t => blocked.has(t.id));
  const options = conflict && !seated ? availableAt(data.bookings, draft.tableIds, start, draft.duration + cleanup, data.now, draft.id) : [];
  const best = current.tables.filter(t => t.capacity >= party && !blocked.has(t.id)).sort((a, b) => a.capacity - b.capacity)[0];
  const catalog = new Map([...data.menu, ...(old?.preorder ?? [])].map(d => [d.id, d]));
  const lines = draft.preorder.map(({ id, quantity }) => ({ ...catalog.get(id)!, quantity }));
  const required = !waiting && (!picked.length || !!conflict || capacity < party || draft.tableIds.length !== picked.length);
  const issue = !scheduled ? "Укажите дату и время." : past ? "Это время уже прошло. Выберите другое." :
    !draft.guestName.trim() ? "Укажите имя гостя." : phoneNumber(draft.phone) === null ? "Проверьте номер телефона." :
    draft.children > draft.guests ? "Детей больше, чем всех гостей." :
    required ? conflict ? "Измените время или стол." : "Выберите достаточно мест для гостей." : "";
  function update(change: Partial<ReservationDraft>) {
    setProblem("");
    if (error) clearError();
    setDraft(d => ({ ...d, ...change }));
  }
  async function chooseDate(day: string, time = draft.time) {
    update({ day, time });
    const request = ++sequence.current;
    setPending(false);
    setDateError("");
    if (!validDate(day) || day.slice(0, 7) === board.day.slice(0, 7) || day.slice(0, 7) === otherMonth?.day.slice(0, 7)) return;
    setPending(true);
    try {
      const result = await getBoard(board.location.id, day);
      if (request !== sequence.current) return;
      if (result.ok) setOtherMonth(result.data);
      else setDateError(result.message);
    } catch {
      if (request === sequence.current) setDateError("Не удалось проверить столы. Повторите попытку.");
    } finally {
      if (request === sequence.current) setPending(false);
    }
  }
  const title = old ? "Изменить бронь" : walkIn ? "Посадить сейчас" : "Новая бронь";
  return (
    <Dialog title={title} close={close} busy={busy} error={dateError || problem || error}
      onSubmit={() => {
        if (issue) { setProblem(issue); return; }
        if (dateError || pending) return;
        submit({ kind: "reserve", booking: draft }, old ? "Изменения сохранены" : waiting ? "Гость в листе ожидания" : walkIn ? "Гости за столом" : "Бронь создана");
      }}
      footer={<>
        {dateError && <button type="button" className={s.textButton} onClick={() => void chooseDate(draft.day)}>Повторить</button>}
        <button type="button" className={s.secondary} onClick={close} disabled={busy}>Отмена</button>
        <button type="submit" className={s.primary} disabled={busy || pending || !!dateError}>{busy ? "Сохраняем…" : old ? "Сохранить" : waiting ? "В лист ожидания" : walkIn ? "Посадить" : "Создать бронь"}</button>
      </>}>
      <div className={s.formFields}>
        {!seated && <div className={s.statusChoice} role="group" aria-label="Статус брони">
          {(["confirmed", "pending", "waiting"] as const).map(status =>
            <button type="button" key={status} aria-pressed={draft.status === status} onClick={() => update({ status, tableIds: status === "waiting" ? [] : draft.tableIds })}>
              {status === "confirmed" ? "Подтверждена" : statusLabel[status]}
            </button>)}
        </div>}
        <div className={s.fields}>
          <label className={s.field}>Имя гостя
            <input required data-initial-focus={!walkIn || undefined} placeholder="Как обращаться" value={draft.guestName} autoComplete="off"
              maxLength={80} onChange={e => update({ guestName: e.target.value })} />
          </label>
          <label className={s.field}>Телефон
            <input type="tel" placeholder="Необязательно" autoComplete="off" maxLength={32} value={draft.phone}
              onChange={e => update({ phone: e.target.value })} />
          </label>
        </div>
        <div className={s.fields} data-booking={seated ? "seated" : "planned"}>
          {!seated ? <>
            <label className={s.field}>Дата
              <input type="date" required lang="ru" min={old && draft.day < today ? dayKey(old.start, zone) : today} max="2099-12-31"
                value={draft.day} onChange={e => void chooseDate(e.target.value)} />
            </label>
            <label className={s.field}>Время
              <input type="time" required value={draft.time} onChange={e => update({ time: e.target.value })} />
            </label>
          </> : <div className={s.field}>Время визита<strong className={s.visitTime}>{rangeText({ start, end }, zone)}</strong></div>}
          <label className={s.field}>Длительность
            <select value={draft.duration} onChange={e => update({ duration: Number(e.target.value) })}>
              {[...new Set([15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360, 480, draft.duration])].sort((a, b) => a - b).map(n =>
                <option key={n} value={n}>{durationLabel(n)}</option>)}
            </select>
          </label>
          <div className={s.field}>Всего гостей<Counter value={draft.guests} label="Всего гостей" set={guests => update({
            guests, children: Math.min(draft.children, guests), ...(walkIn ? { arrived: guests } : {})
          })} /></div>
          {seated && !walkIn && <div className={s.field}>За столом<Counter label="За столом" value={draft.arrived ?? 1} set={arrived => update({ arrived })} /></div>}
        </div>
        <div className={s.pickHeading}>
          <label className={s.field}>Зал
            <select value={draft.roomId} onChange={e => update({ roomId: e.target.value, tableIds: [] })}>
              {data.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          {!waiting && <div className={s.slotSummary}><strong>{capacity ? "Выбрано " + seats(capacity) : "Выберите столы"}</strong>
            {scheduled && <span><Clock3 />До {clock(end, zone)}{dayKey(end, zone) !== draft.day ? " (+1)" : ""}{cleanup ? " + " + cleanup + " мин на уборку" : ""}</span>}
          </div>}
        </div>
        {waiting ? <p className={s.hint}>Стол останется свободным. Когда место появится, откройте запись и выберите стол.</p>
        : <>
          <div className={s.picker} aria-label="Выбор столов" role="group" aria-busy={pending}>
            {current.tables.map(t => {
              const selected = draft.tableIds.includes(t.id);
              const blockedBy = blocked.get(t.id);
              return <button key={t.id} type="button" aria-pressed={selected}
                data-occupied={!!blockedBy} disabled={pending || !!dateError}
                title={blockedBy ? "Занят · показать другое время" : seats(t.capacity)}
                onClick={() => update({ tableIds: selected ? draft.tableIds.filter(v => v !== t.id) : [...draft.tableIds, t.id] })}>
                <strong>{selected && <Check />}Стол {t.label}</strong>
                <span>{blockedBy ? "Занят" : seats(t.capacity)}</span>
              </button>;
            })}
          </div>
          {pending ? <p role="status" className={s.hint}>Проверяем свободные столы…</p> : conflict ? <div className={s.warning}>
            <p><AlertTriangle />Стол {conflict.label} занят в это время с учётом уборки.</p>
            <div className={s.suggestions}>
              {best && <button type="button" onClick={() => update({ tableIds: [best.id] })}>Взять стол {best.label}</button>}
              {options.map(ms => <button key={ms} type="button" onClick={() => void chooseDate(dayKey(ms, zone), clock(ms, zone))}>
                {clock(ms, zone)}{dayKey(ms, zone) !== draft.day ? ", " + displayDate(dayKey(ms, zone)) : ""}
              </button>)}
            </div>
          </div> : capacity < party && (capacity > 0 || best) && <div className={s.suggestions}>
            {capacity > 0 && <span>Нужно ещё {seats(party - capacity)}.</span>}
            {best && <button type="button" onClick={() => update({ tableIds: [best.id] })}>Выбрать стол {best.label} на {seats(best.capacity)}</button>}
          </div>}
        </>}
        <details className={s.details} open={details} onToggle={e => setDetails(e.currentTarget.open)}>
          <summary><MessageSquare />Пожелания и дети{draft.children ? " · " + draft.children : ""}{!seated && " · " + sourceLabel[draft.source]}<ChevronDown /></summary>
          <div className={s.extraFields}>
            <div className={s.fields}>
              <div className={s.field}>Из них детей<Counter label="Из них детей" min={0} max={draft.guests} value={draft.children} set={children => update({ children })} /></div>
              {!seated && <label className={s.field}>Обращение
                <select value={draft.source} onChange={e => update({ source: e.target.value as ReservationDraft["source"] })}>
                  {sources.filter(v => v !== "walk_in").map(v => <option value={v} key={v}>{sourceLabel[v]}</option>)}
                </select>
              </label>}
            </div>
            <label className={s.field}>Пожелания и заметки
              <textarea placeholder="Например, детский стул или место у окна" maxLength={1000} rows={2}
                value={draft.note} onChange={e => update({ note: e.target.value })} />
            </label>
          </div>
        </details>
        <MenuPicker dishes={data.menu} lines={lines} change={items => update({ preorder: items.map(({ id, quantity }) => ({ id, quantity })) })} />
      </div>
    </Dialog>
  );
}
