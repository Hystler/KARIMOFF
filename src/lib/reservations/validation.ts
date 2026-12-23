import { z } from "zod";
import { collides, fit, phoneNumber, shapes, sources, validDate, type Room } from "./model";

// Legacy menu and demo identifiers may be valid PostgreSQL UUIDs without an RFC version nibble.
const id = z.guid();
const version = z.int().min(1);
const table = z.object({
  id: z.int32().refine(n => n !== 0), label: z.string().trim().min(1).max(8),
  shape: z.enum(shapes), capacity: z.int().min(1).max(24),
  x: z.int().min(0).max(960), y: z.int().min(0).max(600), rotated: z.boolean()
});

export function layoutError(room: Room) {
  if (!room.name.trim() || room.name.trim().length > 48) return "Укажите название зала до 48 символов.";
  if (!room.tables.length) return "Добавьте хотя бы один стол.";
  if (new Set(room.tables.map(t => t.id)).size !== room.tables.length) return "Стол добавлен дважды.";
  const labels = new Set<string>();
  for (const t of room.tables) {
    const label = t.label.trim().toLowerCase();
    if (!label || label.length > 8) return "У каждого стола должен быть номер или название до 8 символов.";
    if (labels.has(label)) return "В зале уже есть стол «" + t.label + "». Измените его название.";
    labels.add(label);
    const inside = fit(t);
    if (t.x !== inside.x || t.y !== inside.y) return "Стол «" + t.label + "» выходит за границы зала.";
    if (collides(t, room.tables)) return "У стола «" + t.label + "» мало места. Раздвиньте столы на схеме.";
  }
  return null;
}

export const bookingSchema = z.object({
  id: id.optional(), version: version.optional(), roomId: id,
  status: z.enum(["pending", "confirmed", "waiting", "seated"]), source: z.enum(sources),
  guestName: z.string().trim().min(1, "Укажите имя гостя.").max(80),
  phone: z.string().trim().max(32).refine(v => phoneNumber(v) !== null, "Проверьте номер телефона."),
  guests: z.int().min(1).max(200), children: z.int().min(0).max(200),
  note: z.string().trim().max(1000),
  day: z.string().refine(validDate, "Проверьте дату."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Проверьте время."),
  duration: z.int().min(15).max(1440),
  tableIds: z.array(z.int32().positive()).max(48),
  arrived: z.int().min(1).max(200).nullable(),
  preorder: z.array(z.object({ id, quantity: z.int().min(1).max(200) })).max(100)
}).refine(b => Boolean(b.id) === Boolean(b.version), "Откройте бронь заново.")
  .refine(b => b.children <= b.guests, "Число детей не может быть больше числа гостей.")
  .refine(b => b.status === "waiting" ? !b.tableIds.length : !!b.tableIds.length, "Выберите стол или добавьте гостя в лист ожидания.")
  .refine(b => new Set(b.tableIds).size === b.tableIds.length, "Стол указан дважды.")
  .refine(b => new Set(b.preorder.map(line => line.id)).size === b.preorder.length, "Объедините одинаковые блюда.")
  .refine(b => (b.status === "seated") === (b.arrived !== null), "Укажите число гостей за столом.");

export const commandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("layout"), room: z.object({
    id: z.union([id, z.literal("")]), version: z.int().min(0),
    cleanup: z.int().min(0).max(120), name: z.string().trim().min(1).max(48),
    tables: z.array(table).min(1).max(48)
  }) }),
  z.object({ kind: z.literal("archive"), id, version }),
  z.object({ kind: z.literal("reserve"), booking: bookingSchema }),
  z.object({ kind: z.literal("transition"), id, version,
    to: z.enum(["cancelled", "no_show", "seated", "finished", "confirmed"]),
    arrived: z.int().min(1).max(200).optional()
  })
]);

export class ReservationError extends Error {}

export function fail(message: string): never {
  throw new ReservationError(message);
}
export function failure(error: unknown): { ok: false; message: string } {
  if (error instanceof ReservationError) return { ok: false, message: error.message };
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "23P01") return { ok: false, message: "Стол уже занят в это время. Выберите другой стол или время." };
  if (code === "23505") return { ok: false, message: "Такое название уже используется. Выберите другое." };
  // Query text and parameters may include a guest's contact details.
  console.error("Reservations service", /^[A-Z0-9]{5}$/.test(code) ? code : "unexpected error");
  return { ok: false, message: "Не удалось обновить данные зала. Проверьте соединение и повторите." };
}
