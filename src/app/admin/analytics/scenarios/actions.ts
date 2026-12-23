"use server";

import { revalidatePath } from "next/cache";
import { getAnalyticsScope } from "@/lib/analytics/permissions";
import { getAnalyticsFilterOptions } from "@/lib/analytics/dashboard";
import { purchaseScenarioIdentity, purchaseScenarioRows, type PurchaseScenarioMutation, type PurchaseScenarioResponse } from "@/lib/analytics/scenario-storage";
import { getPostgresSql } from "@/lib/postgres/server";
import { assertTrustedRequestOrigin } from "@/lib/security/csrf";
import { isMaintenanceMode } from "@/lib/maintenance";
import { isStagingUiMode } from "@/lib/staging-ui-mode";

export async function savePurchasePriceChange(location: string | null, identityKey: string | null, edit: PurchaseScenarioMutation): Promise<PurchaseScenarioResponse> {
  if (isMaintenanceMode() || isStagingUiMode()) return { error: "Сохранение сейчас недоступно." };
  if ((location !== null && (typeof location !== "string" || location.length > 200)) || !edit ||
    typeof edit.id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(edit.id) ||
    !["кг", "л", "шт."].includes(edit.unit) || (edit.price !== null &&
      (typeof edit.price !== "number" || !Number.isFinite(edit.price) || edit.price < 0 || edit.price > 1000000 || Math.abs(edit.price * 100 - Math.round(edit.price * 100)) > 1e-6))) {
    return { error: "Проверьте ингредиент и новую цену." };
  }
  try {
    await assertTrustedRequestOrigin();
    const scope = await getAnalyticsScope();
    if (location && !(await getAnalyticsFilterOptions(scope)).locations.some((row) => row.value === location)) return { error: "Эта точка недоступна." };
    const identity = await purchaseScenarioIdentity(scope, location);
    if (identity.identityKey !== identityKey) return { error: "Ваша учётная запись или доступ к точкам изменились. Обновите страницу." };
    const { actor, point } = identity;
    const changes = await getPostgresSql().begin(async (sql) => {
      if (edit.price === null) {
        await sql`delete from public.analytics_purchase_scenarios where actor_key = ${actor} and location_key = ${point} and ingredient_id = ${edit.id}::uuid`;
      } else {
        const [ingredient] = await sql<{ unit: string }[]>`
          select case when unit in ('kg','g') then 'кг' when unit in ('l','ml') then 'л' when unit = 'pcs' then 'шт.' end as unit
          from public.ingredients where id = ${edit.id}::uuid and is_active
        `;
        if (ingredient?.unit !== edit.unit) throw new Error("invalid_ingredient_unit");
        await sql`
          insert into public.analytics_purchase_scenarios (actor_key, location_key, ingredient_id, price, unit)
          values (${actor}, ${point}, ${edit.id}::uuid, ${edit.price}, ${edit.unit})
          on conflict (actor_key, location_key, ingredient_id) do update set price = excluded.price, unit = excluded.unit, updated_at = now()
        `;
      }
      return purchaseScenarioRows(sql, actor, point);
    });
    revalidatePath("/admin/analytics/scenarios");
    return { changes, error: null };
  } catch {
    return { error: "Не удалось сохранить изменение. Проверьте подключение и попробуйте ещё раз." };
  }
}
