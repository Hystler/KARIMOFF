"use server";

import { revalidatePath } from "next/cache";
import { getCurrentStaff } from "@/lib/admin-auth";
import { HallReceiptError, getHallReceiptChoices, mutateHallReceipt } from "@/lib/analytics/hall";
import type { HallVisitReceipts } from "@/lib/analytics/hall-model";
import { AnalyticsAccessError, getAnalyticsScope } from "@/lib/analytics/permissions";
import { assertTrustedRequestOrigin } from "@/lib/security/csrf";

type Result = { ok: true; data: HallVisitReceipts } | { ok: false; message: string };
function failure(error: unknown): Result {
  return { ok: false, message: error instanceof HallReceiptError || error instanceof AnalyticsAccessError
    ? error.message : "Не удалось обновить список чеков. Проверьте соединение и повторите попытку." };
}

export async function loadHallReceiptChoices(visitId: string, search: string): Promise<Result> {
  try {
    await assertTrustedRequestOrigin();
    if (typeof visitId !== "string" || typeof search !== "string") throw new HallReceiptError("Обновите список визитов.");
    const scope = await getAnalyticsScope();
    return { ok: true, data: await getHallReceiptChoices(scope, visitId, search) };
  } catch (error) {
    return failure(error);
  }
}

export async function changeHallReceipt(visitId: string, saleId: string, attach: boolean, search: string): Promise<Result> {
  try {
    await assertTrustedRequestOrigin();
    if (typeof visitId !== "string" || typeof saleId !== "string" || typeof attach !== "boolean" || typeof search !== "string") {
      throw new HallReceiptError("Выберите визит и чек заново.");
    }
    const staff = await getCurrentStaff();
    if (!staff) throw new AnalyticsAccessError();
    const scope = await getAnalyticsScope();
    const data = await mutateHallReceipt({ staff, scope, visitId, saleId, attach, search });
    revalidatePath("/admin/analytics/hall");
    return { ok: true, data };
  } catch (error) {
    return failure(error);
  }
}
