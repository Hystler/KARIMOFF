import { combineHours, operatingHours, operatingSlots, type OperatingWindow } from "./operating-hours";
import { addCalendarDays, getDateKey, getZonedParts, startOfZonedDay, zonedDateTimeToUtc } from "./periods";
import type { AnalyticsRange } from "./types";

const HOUR = 3_600_000;
const MINUTE = 60_000;
export const HALL_RECEIPT_GRACE_MINUTES = 15;
export const HALL_FORECAST_DAYS = 14;

export type HallRoom = {
  id: string;
  name: string;
  locationId: string;
  locationName: string;
  timezone: string;
  schedule: OperatingWindow;
  active: boolean;
  tables: Array<{ id: number; label: string; capacity: number; active: boolean }>;
};
export type HallVisit = {
  id: string;
  roomId: string;
  status: "pending" | "confirmed" | "waiting" | "seated" | "finished" | "cancelled" | "no_show";
  source: "phone" | "visit" | "message" | "walk_in";
  guests: number;
  arrived: number | null;
  startsAt: number;
  seatedAt: number | null;
  finishedAt: number | null;
  tableIds: number[];
  preorder: Array<{ id: string; name: string; quantity: number }>;
};
export type HallReceiptLink = {
  reservationId: string;
  saleId: string;
  paidAt: number | null;
  netRevenue: number | null;
};

export type HallReceiptChoice = {
  saleId: string;
  number: string | null;
  terminal: string | null;
  paidAt: string | null;
  netRevenue: number | null;
  linked: boolean;
};
export type HallVisitReceipts = {
  receipts: HallReceiptChoice[];
  moreAvailable: boolean;
};

export type HallVisitRow = {
  id: string;
  day: string;
  time: string;
  seatedAt: number;
  locationName: string;
  roomName: string;
  timezone: string;
  tables: string;
  guests: number;
  finished: boolean;
  linked: number;
  stale: number;
  revenue: number | null;
};
export type HallHeatmapCell = {
  weekday: number;
  hour: number;
  visits: number;
  guestHours: number;
  availableSeatHours: number;
  fill: number | null;
};
export type HallTableRow = {
  key: number;
  room: string;
  location: string;
  label: string;
  capacity: number;
  active: boolean;
  visits: number;
  sharedVisits: number;
  linkedVisits: number;
  revenue: number | null;
  averageCheck: number | null;
  revenuePerGuest: number | null;
  coverage: number | null;
};

type TableActivity = {
  visits: number;
  sharedVisits: number;
  linkedVisits: number;
  allocatedRevenue: number;
  allocatedChecks: number;
  allocatedGuests: number;
};

export type HallDashboard = {
  periodLabel: string;
  visits: number;
  guests: number;
  averageParty: number | null;
  averageDurationMinutes: number | null;
  completedVisits: number;
  walkIns: number;
  booked: number;
  cancelled: number;
  noShows: number;
  openBookings: number;
  currentSeats: number;
  currentTables: number;
  availableSeatHours: number;
  seatFill: number | null;
  turnsPerTableDay: number | null;
  outsideHoursVisits: number;
  archivedLayoutVisits: number;
  linkedVisits: number;
  linkedGuests: number;
  linkedReceipts: number;
  staleLinks: number;
  linkedRevenue: number;
  revenuePerGuest: number | null;
  paidRevenueInPeriod: number;
  revpash: number | null;
  heatmap: HallHeatmapCell[];
  tables: HallTableRow[];
  forecast: Array<{ day: string; visits: number; guests: number; preorderUnits: number; preorderVisits: number }>;
  forecastDishes: Array<{ id: string; name: string; units: number; visits: number }>;
  forecastTotals: { visits: number; guests: number; preorderUnits: number; preorderVisits: number };
  visitRows: HallVisitRow[];
};

type Slot = { weekday: number; hour: number; startsAt: number; endsAt: number };

function divide(numerator: number, denominator: number) {
  return denominator > 0 ? numerator / denominator : null;
}

export function hallPercent(numerator: number, denominator: number) {
  const ratio = divide(numerator, denominator);
  return ratio === null ? null : ratio * 100;
}

export function hallForecastEnd(now: number, timezone: string) {
  return startOfZonedDay(addCalendarDays(getDateKey(new Date(now), timezone), HALL_FORECAST_DAYS), timezone).getTime();
}

function daySlots(day: string, { timezone, schedule }: HallRoom): Slot[] {
  const [year, month, date] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay() || 7;
  const boundary = (hour: number, minute: number) =>
    zonedDateTimeToUtc({ year, month, day: date, hour, minute, second: 0 }, timezone).getTime();
  return operatingSlots(schedule).map(({ hour, startMinute, endMinute }) => ({
    weekday, hour, startsAt: boundary(hour, startMinute), endsAt: boundary(hour, endMinute)
  }));
}

function overlapHours(firstStart: number, firstEnd: number, secondStart: number, secondEnd: number) {
  return Math.max(0, Math.min(firstEnd, secondEnd) - Math.max(firstStart, secondStart)) / HOUR;
}

function localTime(at: number, timezone: string) {
  const { hour, minute } = getZonedParts(new Date(at), timezone);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function buildHallDashboard({ rooms, visits, links, range, now }: {
  rooms: HallRoom[];
  visits: HallVisit[];
  links: HallReceiptLink[];
  range: AnalyticsRange;
  now: number;
}): HallDashboard {
  const from = range.from.getTime();
  const until = Math.min(now, range.to.getTime());
  const inPeriod = (at: number) => at >= from && at < until;
  const roomsById = new Map(rooms.map(room => [room.id, room]));
  const activeTables = new Set(rooms.flatMap(room => room.active ? room.tables.filter(table => table.active).map(table => table.id) : []));
  const activeRooms = rooms.filter(room => room.tables.some(table => activeTables.has(table.id)));
  const activeRoomIds = new Set(activeRooms.map(room => room.id));
  const hours = combineHours(rooms.map(room => operatingHours(room.schedule)));
  const heatmap = Array.from({ length: 7 }, (_, index) => hours.map(hour => ({
    weekday: index + 1, hour, visits: 0, guestHours: 0, availableSeatHours: 0, fill: null as number | null
  }))).flat();
  const cells = new Map(heatmap.map(cell => [`${cell.weekday}:${cell.hour}`, cell]));
  const cachedSlots = new Map<string, Slot[]>();
  function slotsFor(day: string, room: HallRoom) {
    const key = `${room.timezone}:${room.schedule.from}-${room.schedule.to}:${day}`;
    let slots = cachedSlots.get(key);
    if (!slots) {
      slots = daySlots(day, room);
      cachedSlots.set(key, slots);
    }
    return slots;
  }
  function eachSlot(start: number, end: number, room: HallRoom, handle: (cell: HallHeatmapCell, hours: number) => void) {
    if (end <= start) return;
    const lastDay = getDateKey(new Date(end - 1), room.timezone);
    for (let day = getDateKey(new Date(start), room.timezone); day <= lastDay; day = addCalendarDays(day, 1)) {
      for (const slot of slotsFor(day, room)) {
        const hours = overlapHours(start, end, slot.startsAt, slot.endsAt);
        if (hours > 0) handle(cells.get(`${slot.weekday}:${slot.hour}`)!, hours);
      }
    }
  }

  let currentSeats = 0;
  let tableDays = 0;
  for (const room of activeRooms) {
    const tables = room.tables.filter(table => activeTables.has(table.id));
    const seats = tables.reduce((sum, table) => sum + table.capacity, 0);
    currentSeats += seats;
    const dailyMinutes = operatingSlots(room.schedule).reduce((sum, slot) => sum + slot.endMinute - slot.startMinute, 0);
    let openHours = 0;
    eachSlot(from, until, room, (cell, hours) => {
      cell.availableSeatHours += hours * seats;
      openHours += hours;
    });
    tableDays += tables.length * openHours * 60 / dailyMinutes;
  }

  const linksByVisit = new Map<string, HallReceiptLink[]>();
  for (const link of links) {
    const list = linksByVisit.get(link.reservationId) ?? [];
    list.push(link);
    linksByVisit.set(link.reservationId, list);
  }
  const tableActivity = new Map<number, TableActivity>();
  const forecastDays = new Map<string, HallDashboard["forecast"][number]>();
  const forecastEnds = new Map<string, number>();
  const dishStats = new Map<string, HallDashboard["forecastDishes"][number]>();
  for (const timezone of new Set(rooms.map(room => room.timezone))) {
    forecastEnds.set(timezone, hallForecastEnd(now, timezone));
    let day = getDateKey(new Date(now), timezone);
    for (let offset = 0; offset < HALL_FORECAST_DAYS; offset += 1) {
      if (!forecastDays.has(day)) forecastDays.set(day, { day, visits: 0, guests: 0, preorderUnits: 0, preorderVisits: 0 });
      day = addCalendarDays(day, 1);
    }
  }

  let actualVisits = 0;
  let guests = 0;
  let durationSum = 0;
  let completedVisits = 0;
  let walkIns = 0;
  let booked = 0;
  let cancelled = 0;
  let noShows = 0;
  let openBookings = 0;
  let outsideHoursVisits = 0;
  let archivedLayoutVisits = 0;
  let activeTableTurns = 0;
  let linkedVisits = 0;
  let linkedGuests = 0;
  let linkedReceipts = 0;
  let staleLinks = 0;
  let linkedRevenue = 0;
  let paidRevenueInPeriod = 0;
  let paidReceiptsInPeriod = 0;
  const visitRows: HallVisitRow[] = [];

  for (const visit of visits) {
    const room = roomsById.get(visit.roomId);
    if (!room) continue;
    if (inPeriod(visit.startsAt) && visit.source !== "walk_in") {
      booked += 1;
      if (visit.status === "cancelled") cancelled += 1;
      else if (visit.status === "no_show") noShows += 1;
      else if (visit.status !== "finished" && visit.status !== "seated") openBookings += 1;
    }

    if (visit.status === "confirmed" && visit.startsAt >= now && visit.startsAt < forecastEnds.get(room.timezone)!) {
      const day = forecastDays.get(getDateKey(new Date(visit.startsAt), room.timezone));
      if (day) {
        day.visits += 1;
        day.guests += visit.guests;
        if (visit.preorder.length) day.preorderVisits += 1;
        const seen = new Set<string>();
        for (const line of visit.preorder) {
          day.preorderUnits += line.quantity;
          const dish = dishStats.get(line.id) ?? { id: line.id, name: line.name, units: 0, visits: 0 };
          dish.units += line.quantity;
          if (!seen.has(line.id)) dish.visits += 1;
          dishStats.set(line.id, dish);
          seen.add(line.id);
        }
      }
    }

    if (visit.seatedAt === null || visit.arrived === null) continue;
    const validLinks = (linksByVisit.get(visit.id) ?? []).filter(link => link.paidAt !== null && link.netRevenue !== null);
    // RevPASH uses the receipt payment time. A check can close after midnight,
    // so this includes linked visits seated just before the reporting interval.
    const periodLinks = validLinks.filter(link => inPeriod(link.paidAt!));
    paidReceiptsInPeriod += periodLinks.length;
    paidRevenueInPeriod += periodLinks.reduce((sum, link) => sum + link.netRevenue!, 0);

    const occupiedFrom = Math.max(from, visit.seatedAt);
    const occupiedUntil = Math.min(until, visit.finishedAt ?? until);
    if (activeRoomIds.has(room.id)) {
      eachSlot(occupiedFrom, occupiedUntil, room, (cell, hours) => { cell.guestHours += hours * visit.arrived!; });
    }

    if (!inPeriod(visit.seatedAt)) continue;
    actualVisits += 1;
    guests += visit.arrived;
    if (visit.source === "walk_in") walkIns += 1;
    if (visit.finishedAt !== null && visit.finishedAt <= until && visit.finishedAt >= visit.seatedAt) {
      completedVisits += 1;
      durationSum += (visit.finishedAt - visit.seatedAt) / MINUTE;
    }
    const local = getZonedParts(new Date(visit.seatedAt), room.timezone);
    const day = getDateKey(new Date(visit.seatedAt), room.timezone);
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay() || 7;
    const arrivalCell = cells.get(`${weekday}:${local.hour}`);
    const duringService = slotsFor(day, room).some(slot => visit.seatedAt! >= slot.startsAt && visit.seatedAt! < slot.endsAt);
    if (arrivalCell && duringService) arrivalCell.visits += 1;
    else outsideHoursVisits += 1;
    if (!activeRoomIds.has(visit.roomId)) archivedLayoutVisits += 1;
    const cohortLinks = validLinks.filter(link => link.paidAt! < until);
    const stale = (linksByVisit.get(visit.id)?.length ?? 0) - validLinks.length;
    const revenue = cohortLinks.reduce((sum, link) => sum + link.netRevenue!, 0);
    staleLinks += stale;
    if (cohortLinks.length) {
      linkedVisits += 1;
      linkedGuests += visit.arrived;
      linkedReceipts += cohortLinks.length;
      linkedRevenue += revenue;
    }
    const assignedTables = room.tables.filter(table => visit.tableIds.includes(table.id));
    for (const table of assignedTables) {
      if (activeTables.has(table.id)) activeTableTurns += 1;
      const activity = tableActivity.get(table.id) ?? { visits: 0, sharedVisits: 0, linkedVisits: 0,
        allocatedRevenue: 0, allocatedChecks: 0, allocatedGuests: 0 };
      activity.visits += 1;
      if (assignedTables.length > 1) activity.sharedVisits += 1;
      if (cohortLinks.length) {
        // The reservation has no individual table-to-check mapping. Weight all
        // monetary and guest/check denominators equally across assigned tables.
        const fraction = 1 / assignedTables.length;
        activity.linkedVisits += 1;
        activity.allocatedRevenue += revenue * fraction;
        activity.allocatedChecks += cohortLinks.length * fraction;
        activity.allocatedGuests += visit.arrived * fraction;
      }
      tableActivity.set(table.id, activity);
    }
    visitRows.push({ id: visit.id, day, seatedAt: visit.seatedAt, time: localTime(visit.seatedAt, room.timezone), locationName: room.locationName,
      roomName: room.name, timezone: room.timezone, tables: room.tables.filter(table => visit.tableIds.includes(table.id)).map(table => table.label).join(", "),
      guests: visit.arrived, finished: visit.finishedAt !== null && visit.finishedAt <= until,
      linked: validLinks.length, stale, revenue: validLinks.length ? validLinks.reduce((sum, link) => sum + link.netRevenue!, 0) : null });
  }

  for (const cell of heatmap) cell.fill = hallPercent(cell.guestHours, cell.availableSeatHours);
  const availableSeatHours = heatmap.reduce((sum, cell) => sum + cell.availableSeatHours, 0);
  const occupiedGuestHours = heatmap.reduce((sum, cell) => sum + cell.guestHours, 0);
  const tables = rooms.flatMap(room => room.tables.flatMap(table => {
    const activity = tableActivity.get(table.id);
    if (!activity) return [];
    const { visits, sharedVisits, linkedVisits, allocatedRevenue, allocatedChecks, allocatedGuests } = activity;
    return [{ key: table.id, room: room.name, location: room.locationName,
      label: table.label, capacity: table.capacity, active: activeTables.has(table.id), visits, sharedVisits, linkedVisits,
      revenue: linkedVisits ? allocatedRevenue : null, averageCheck: divide(allocatedRevenue, allocatedChecks),
      revenuePerGuest: divide(allocatedRevenue, allocatedGuests), coverage: hallPercent(linkedVisits, visits) }];
  })).sort((a, b) => b.visits - a.visits || a.key - b.key);
  const forecast = [...forecastDays.values()].sort((a, b) => a.day.localeCompare(b.day));
  const forecastTotals = forecast.reduce((sum, day) => ({ visits: sum.visits + day.visits, guests: sum.guests + day.guests,
    preorderUnits: sum.preorderUnits + day.preorderUnits, preorderVisits: sum.preorderVisits + day.preorderVisits }),
    { visits: 0, guests: 0, preorderUnits: 0, preorderVisits: 0 });
  return {
    periodLabel: range.label, visits: actualVisits, guests, averageParty: divide(guests, actualVisits),
    averageDurationMinutes: divide(durationSum, completedVisits), completedVisits, walkIns, booked, cancelled, noShows, openBookings,
    currentSeats, currentTables: activeTables.size, availableSeatHours,
    seatFill: actualVisits || occupiedGuestHours > 0 ? hallPercent(occupiedGuestHours, availableSeatHours) : null,
    turnsPerTableDay: actualVisits ? divide(activeTableTurns, tableDays) : null,
    outsideHoursVisits, archivedLayoutVisits, linkedVisits, linkedGuests, linkedReceipts, staleLinks, linkedRevenue,
    revenuePerGuest: divide(linkedRevenue, linkedGuests), paidRevenueInPeriod,
    revpash: paidReceiptsInPeriod > 0 ? divide(paidRevenueInPeriod, availableSeatHours) : null,
    heatmap, tables, forecast, forecastDishes: [...dishStats.values()].sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, "ru")),
    forecastTotals, visitRows: visitRows.reverse()
  };
}
