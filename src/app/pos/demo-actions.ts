"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { getCurrentStaff } from "@/lib/admin-auth";
import { isLocalDemoRequest } from "@/lib/demo-guest";
import { isMaintenanceMode } from "@/lib/maintenance";
import { checkout, commandSchema, readFloor, type DemoCommand } from "@/lib/order-flow/demo-dining";
import type { DemoFloor } from "@/lib/order-flow/demo-bill";
import { transitionOrder } from "@/lib/order-flow/service";
import { getPostgresSql } from "@/lib/postgres/server";
import { clock, dayKey, type Outcome } from "@/lib/reservations/model";
import { allowedLocation } from "@/lib/reservations/queries";
import { saveDiningChange } from "@/lib/reservations/service";
import { fail, failure } from "@/lib/reservations/validation";

async function demoAccess(locationId: string) {
  const request = await headers();
  if (
    !isLocalDemoRequest(process.env, request.get("host")) ||
    request.get("origin") !== "http://" + request.get("host") ||
    process.env.TEST_ORDER_MODE === "true" ||
    process.env.EVOTOR_POS_PAYMENTS_ENABLED === "true" ||
    process.env.EVOTOR_TERMINAL_BRIDGE_ENABLED === "true" ||
    isMaintenanceMode() ||
    !z.guid().safeParse(locationId).success
  )
    fail("Демокасса доступна только на локальном тестовом стенде.");
  const staff = await getCurrentStaff();
  if (!staff?.demoRole) fail("Войдите в локальную демоверсию заново.");
  return { staff, location: await allowedLocation(staff, locationId) };
}

export async function demoFloor(locationId: string): Promise<Outcome<DemoFloor>> {
  try {
    const { location } = await demoAccess(locationId);
    return { ok: true, data: await readFloor(location) };
  } catch (error) {
    return failure(error);
  }
}

type Update = { message: string; visitId: string | null };
export async function updateDemoBill(locationId: string, input: DemoCommand): Promise<Outcome<Update>> {
  try {
    const { staff, location } = await demoAccess(locationId);
    const parsed = commandSchema.safeParse(input);
    if (!parsed.success) fail("Проверьте стол, сумму и состав заказа.");
    const cmd = parsed.data;
    let data: Update;
    if (cmd.kind === "seat") {
      const now = Date.now();
      const saved = await saveDiningChange(staff, location.id, {
        kind: "reserve",
        booking: {
          roomId: cmd.roomId,
          tableIds: [cmd.tableId],
          duration: cmd.duration,
          guests: cmd.guests,
          arrived: cmd.guests,
          children: 0,
          day: dayKey(now, location.timezone),
          time: clock(now, location.timezone),
          guestName: "Гости зала",
          phone: "",
          note: "",
          preorder: [],
          source: "walk_in",
          status: "seated"
        }
      });
      data = { message: "Стол открыт. Добавьте блюда из меню.", visitId: saved.id };
    } else if (cmd.kind === "finish") {
      await saveDiningChange(staff, location.id, {
        kind: "transition",
        to: "finished",
        id: cmd.visitId,
        version: cmd.version
      });
      data = { message: "Визит завершён. Стол освободится после уборки.", visitId: null };
    } else if (cmd.kind === "serve") {
      const [row] = await getPostgresSql()`
        select id from public.orders where id=${cmd.orderId} and location_id=${location.id}
        and source='pos' and not is_test and kitchen_status='ready'
        and source_metadata->>'payment_provider'='acore_demo_table'
        and source_metadata->>'acore_demo_visit'=${cmd.visitId}
      `;
      if (!row) fail("Проверьте готовность этого заказа.");
      await transitionOrder({
        orderId: cmd.orderId,
        actorRole: staff.role,
        actorId: staff.id,
        status: "handed_out",
        deviceSource: "demo-waiter",
        allowDemoTable: true
      });
      data = { message: "Блюда поданы.", visitId: cmd.visitId };
    } else {
      const number = await checkout(staff, location, cmd);
      const sent = number ? "Заказ " + number + " передан на кухню." : "";
      const paid =
        cmd.method === "later"
          ? ""
          : "Демо · Оплачено " + (cmd.amountKopecks / 100).toLocaleString("ru-RU") + " ₽.";
      data = { visitId: cmd.visitId, message: [paid, sent].filter(Boolean).join(" ") };
    }
    for (const path of [
      "/pos",
      "/kitchen",
      "/admin",
      "/admin/orders",
      "/admin/reservations",
      "/admin/analytics"
    ])
      revalidatePath(path);
    return { ok: true, data };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P0001" && /^[А-ЯЁ]/.test(error.message))
      return { ok: false, message: error.message.slice(0, 180) };
    return failure(error);
  }
}
