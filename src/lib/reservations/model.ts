import { addCalendarDays, getDateKey, getZonedParts, startOfZonedDay, zonedDateTimeToUtc } from "../analytics/periods";
import type { OrderLocation } from "../order-flow/types";

export const statuses = ["pending", "confirmed", "waiting", "seated", "finished", "cancelled", "no_show"] as const;
export const sources = ["phone", "visit", "message", "walk_in"] as const;
export const shapes = ["round", "square", "long", "booth"] as const;
export type Status = typeof statuses[number];
export type Source = typeof sources[number];
export type Shape = typeof shapes[number];
export type Table = { id: number; label: string; shape: Shape; x: number; y: number; rotated: boolean; capacity: number };
export type Room = { id: string; name: string; cleanup: number; version: number; tables: Table[] };
export type Dish = { id: string; name: string; price: number };
export type Line = Dish & { quantity: number };
export type Reservation = {
  id: string;
  version: number;
  roomId: string;
  status: Status;
  source: Source;
  guestName: string;
  phone: string;
  guests: number;
  children: number;
  note: string;
  start: number;
  end: number;
  cleanup: number;
  seatedAt: number | null;
  arrived: number | null;
  finishedAt: number | null;
  occupiedFrom: number | null;
  occupiedUntil: number | null;
  tableIds: number[];
  labels: string[];
  preorder: Line[];
};
export type Board = {
  location: OrderLocation;
  day: string;
  now: number;
  rooms: Room[];
  bookings: Reservation[];
  menu: Dish[];
};
export type ReservationDraft = Pick<Reservation, "roomId" | "source" | "guestName" | "phone" | "guests" | "children" | "note" | "tableIds"> & {
  day: string; time: string; duration: number; status: "pending" | "confirmed" | "waiting" | "seated";
  preorder: Pick<Line, "id" | "quantity">[];
  arrived: number | null;
  id?: string; version?: number;
};
export type Command =
  | { kind: "reserve"; booking: ReservationDraft }
  | { kind: "transition"; id: string; version: number; to: "finished" | "cancelled" | "no_show" | "confirmed" | "seated"; arrived?: number }
  | { kind: "layout"; room: Room }
  | { kind: "archive"; id: string; version: number };
export type Outcome<T> = { ok: true; data: T } | { ok: false; message: string };

export const statusLabel: Record<Status, string> = {
  pending: "Уточнить", confirmed: "Подтверждено", waiting: "Лист ожидания", seated: "За столом",
  finished: "Завершено", cancelled: "Отменено", no_show: "Не пришли"
};
export const sourceLabel: Record<Source, string> = {
  phone: "По телефону", visit: "Лично", message: "В переписке", walk_in: "Без брони"
};
export const shapeLabel: Record<Shape, string> = {
  square: "Квадратный", round: "Круглый", long: "Прямоугольный", booth: "С диванами"
};

export const MINUTE = 60_000;
export const isOpen = (status: Status) => status === "pending" || status === "confirmed" || status === "seated" || status === "waiting";
export const pad = (n: number) => String(n).padStart(2, "0");
export const clock = (ms: number, zone: string) => {
  const p = getZonedParts(new Date(ms), zone);
  return pad(p.hour) + ":" + pad(p.minute);
};
export const dayKey = (ms: number, zone: string) => getDateKey(new Date(ms), zone);
export function at(dayKey: string, time: string, zone: string) {
  const [year, month, day] = dayKey.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return zonedDateTimeToUtc({ year, month, day, hour, minute, second: 0 }, zone).getTime();
}
export function validDate(s: string) {
  return /^20\d{2}-\d{2}-\d{2}$/.test(s) && addCalendarDays(s, 0) === s;
}
export function dayBounds(day: string, zone: string) {
  return [startOfZonedDay(day, zone).getTime(), startOfZonedDay(addCalendarDays(day, 1), zone).getTime()] as const;
}
export function displayDate(day: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }) {
  return new Date(day + "T12:00:00Z").toLocaleDateString("ru-RU", { ...opts, timeZone: "UTC" });
}
export function calendarDays(day: string) {
  const first = day.slice(0, 7) + "-01";
  const monday = addCalendarDays(first, -((new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => addCalendarDays(monday, i));
}
export function seats(n: number) {
  return n + " " + plural(n, ["место", "места", "мест"]);
}
export function people(n: number) {
  return n + " " + plural(n, ["гость", "гостя", "гостей"]);
}
export function plural(n: number, forms: [string, string, string]) {
  if (n % 100 >= 11 && n % 100 <= 14) return forms[2];
  return n % 10 === 1 ? forms[0] : n % 10 >= 2 && n % 10 <= 4 ? forms[1] : forms[2];
}
export function durationLabel(minutes: number) {
  return [Math.floor(minutes / 60) ? Math.floor(minutes / 60) + " ч" : "", minutes % 60 ? minutes % 60 + " мин" : ""].filter(Boolean).join(" ");
}
export function phoneNumber(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!value.trim()) return "";
  if (/[^\d\s()+-]/.test(value) || !/^\+?[^+]+$/.test(value.trim())) return null;
  if (/^[78]\d{10}$/.test(digits)) return "+7" + digits.slice(1);
  if (/^\d{10}$/.test(digits) && !value.trim().startsWith("+")) return "+7" + digits;
  if (value.trim().startsWith("+") && /^[1-9]\d{6,14}$/.test(digits) && digits[0] !== "7") return "+" + digits;
  return null;
}
export function overlaps(booking: Reservation, start: number, until: number, now: number) {
  // A party still at a table after its scheduled end must be checked out before another immediate seating.
  return booking.occupiedFrom !== null && booking.occupiedUntil !== null &&
    booking.occupiedFrom < until && (booking.occupiedUntil > start || (booking.status === "seated" && start <= now));
}
export function occupiedTables(bookings: Reservation[], start: number, end: number, now: number, except?: string) {
  const result = new Map<number, Reservation>();
  for (const b of bookings) {
    if (b.id === except || !overlaps(b, start, end, now)) continue;
    for (const id of b.tableIds) {
      if (b.status === "seated" || !result.has(id)) result.set(id, b);
    }
  }
  return result;
}
export function availableAt(bookings: Reservation[], ids: number[], start: number, minutes: number, now: number, except?: string) {
  const options: number[] = [];
  for (let offset = 15; offset <= 240 && options.length < 3; offset += 15) {
    const from = start + offset * MINUTE;
    if (from < now) continue;
    const busy = occupiedTables(bookings, from, from + minutes * MINUTE, now, except);
    if (ids.every((id) => !busy.has(id))) options.push(from);
  }
  return options;
}
export function assignedSeats(booking: Reservation, table: Table, tables: Table[]) {
  const index = booking.tableIds.indexOf(table.id);
  if (index < 0) return 0;
  const before = booking.tableIds.slice(0, index).reduce((n, id) => n + (tables.find(t => t.id === id)?.capacity ?? 0), 0);
  return Math.min(table.capacity, Math.max(0, (booking.arrived ?? booking.guests) - before));
}
export const PLAN = { width: 960, height: 600 };
export function sizeOf(t: Pick<Table, "shape" | "rotated" | "capacity">) {
  const wide = t.shape === "long" || t.shape === "booth";
  const extra = Math.max(0, Math.ceil((t.capacity - (wide ? 6 : 4)) / 2)) * 8;
  const w = (wide ? 176 : 122) + extra;
  const h = wide ? 112 : 122 + extra;
  return t.rotated ? { w: h, h: w } : { w, h };
}
export function fit(t: Table) {
  const { w, h } = sizeOf(t);
  return {
    ...t,
    x: Math.round(Math.min(PLAN.width - w / 2 - 5, Math.max(w / 2 + 5, t.x))),
    y: Math.round(Math.min(PLAN.height - h / 2 - 5, Math.max(h / 2 + 5, t.y)))
  };
}
export function collides(t: Table, tables: Table[]) {
  const a = sizeOf(t);
  return tables.some(other => {
    const b = sizeOf(other);
    return other.id !== t.id && Math.abs(t.x - other.x) < (a.w + b.w) / 2 + 4 && Math.abs(t.y - other.y) < (a.h + b.h) / 2 + 4;
  });
}
export function addTable(tables: Table[]): { tables: Table[]; added: Table; compact: boolean } | null {
  let index = 1;
  while (tables.some(t => t.label === String(index))) index++;
  const extra: Table = { id: Math.min(0, ...tables.map(t => t.id)) - 1, label: String(index), x: 0, y: 0, shape: "square", capacity: 4, rotated: false };
  for (let y = 70; y <= PLAN.height - 70; y += 10) {
    for (let x = 70; x <= PLAN.width - 70; x += 10) {
      const added = { ...extra, x, y };
      if (!collides(added, tables)) return { tables: [...tables, added], added, compact: false };
    }
  }
  // Offer reflow explicitly. Keep the table IDs so that all bookings survive a new arrangement.
  const rows: { items: Table[]; width: number; height: number }[] = [];
  for (const t of [...tables, extra]) {
    const { w, h } = sizeOf(t);
    let row = rows[rows.length - 1];
    if (!row || row.width + w + 8 > PLAN.width - 12) {
      row = { items: [], width: 0, height: 0 };
      rows.push(row);
    }
    row.width += w + (row.items.length ? 8 : 0);
    row.height = Math.max(row.height, h);
    row.items.push(t);
  }
  const marginY = (PLAN.height - rows.reduce((sum, r) => sum + r.height, 0)) / (rows.length + 1);
  if (marginY < 6) return null;
  let top = marginY;
  const result = rows.flatMap(row => {
    const marginX = (PLAN.width - row.width) / (row.items.length + 1);
    let left = marginX;
    const y = Math.round(top + row.height / 2);
    top += marginY + row.height;
    return row.items.map(t => {
      const { w } = sizeOf(t);
      const x = Math.round(left + w / 2);
      left += w + marginX + 8;
      return fit({ ...t, x, y });
    });
  });
  return { tables: result, added: result[result.length - 1], compact: true };
}
export function newRoom(name: string): Room {
  const layout: [number, number, Shape, number][] = [
    [140, 110, "booth", 6], [370, 110, "booth", 6], [600, 110, "booth", 6], [820, 110, "round", 4],
    [125, 330, "square", 2], [325, 330, "round", 4], [540, 330, "round", 4], [800, 330, "long", 8]
  ];
  return { id: "", version: 0, name, cleanup: 10,
    tables: layout.map(([x, y, shape, capacity], i) => ({ id: -i - 1, label: String(i + 1), x, y, shape, capacity, rotated: false }))
  };
}
