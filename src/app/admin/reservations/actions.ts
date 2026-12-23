"use server";

import { getCurrentStaff } from "@/lib/admin-auth";
import { assertTrustedRequestOrigin } from "@/lib/security/csrf";
import type { Board, Command, Outcome } from "@/lib/reservations/model";
import { allowedLocation, boardFor, canManageRooms, preparationFor } from "@/lib/reservations/queries";
import { saveDiningChange } from "@/lib/reservations/service";
import { failure } from "@/lib/reservations/validation";

export async function getBoard(locationId: string, day?: string): Promise<Outcome<Board>> {
  try {
    await assertTrustedRequestOrigin();
    const location = await allowedLocation(await getCurrentStaff(), locationId);
    return { ok: true, data: await boardFor(location, day) };
  } catch (error) {
    return failure(error);
  }
}

export async function saveChange(locationId: string, command: Command): Promise<Outcome<{
  id: string | null; roomId: string; day: string | null;
}>> {
  try {
    await assertTrustedRequestOrigin();
    const data = await saveDiningChange(await getCurrentStaff(), locationId, command);
    return { ok: true, data };
  } catch (error) {
    return failure(error);
  }
}

export async function getPreparation(locationId: string, date: string): Promise<Outcome<Awaited<ReturnType<typeof preparationFor>>>> {
  try {
    await assertTrustedRequestOrigin();
    const staff = await getCurrentStaff();
    if (!staff || !canManageRooms(staff)) return { ok: false, message: "Нет доступа к общему складу." };
    const location = await allowedLocation(staff, locationId);
    return { ok: true, data: await preparationFor(location, date) };
  } catch (error) {
    return failure(error);
  }
}
