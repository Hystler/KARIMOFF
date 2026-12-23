import "server-only";

import { createHash } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { getAdminActorHash, getCurrentStaff } from "@/lib/admin-auth";
import { getPostgresSql } from "@/lib/postgres/server";
import { isMaintenanceMode } from "@/lib/maintenance";
import { isStagingUiMode } from "@/lib/staging-ui-mode";
import type { PurchasePriceChange } from "./sensitivity";
import type { AnalyticsScope } from "./types";

export type SavedPurchaseChange = PurchasePriceChange & { name: string };
export type PurchaseScenario = { changes: SavedPurchaseChange[]; storageAvailable: boolean; canSave: boolean; identityKey: string | null };
export type PurchaseScenarioMutation = { id: string; price: number | null; unit: string };
export type PurchaseScenarioResponse = { changes: SavedPurchaseChange[]; error: null } | { error: string };

export async function purchaseScenarioIdentity(scope: AnalyticsScope, location: string | null) {
  const staff = await getCurrentStaff();
  if (!staff || !["owner", "admin", "manager"].includes(staff.role) || scope.locationIds?.length === 0) {
    throw new Error("purchase_scenario_access_denied");
  }
  const actor = staff.id ? `staff:${staff.id}` : staff.legacy ? `legacy:${getAdminActorHash()}` : null;
  if (!actor) throw new Error("purchase_scenario_actor_unavailable");
  const point = createHash("sha256").update(JSON.stringify([location, scope.locationIds ? [...scope.locationIds].sort() : null])).digest("hex");
  const identityKey = createHash("sha256").update(`${actor}:${point}`).digest("hex");
  return { actor, point, identityKey };
}

export async function purchaseScenarioRows(sql: Sql | TransactionSql, actor: string, point: string) {
  return sql<SavedPurchaseChange[]>`
    select sc.ingredient_id::text as id, i.name, sc.price::float8, sc.unit
    from public.analytics_purchase_scenarios sc join public.ingredients i on i.id = sc.ingredient_id
    where sc.actor_key = ${actor} and sc.location_key = ${point}
    order by i.name, sc.ingredient_id
  `;
}

export async function loadPurchaseScenario(scope: AnalyticsScope, location: string | null): Promise<PurchaseScenario> {
  let identityKey: string | null = null;
  try {
    const identity = await purchaseScenarioIdentity(scope, location);
    const { actor, point } = identity;
    identityKey = identity.identityKey;
    const sql = getPostgresSql();
    const [relation] = await sql<{ exists: boolean }[]>`select to_regclass('public.analytics_purchase_scenarios') is not null as exists`;
    if (relation?.exists) {
      const changes = await purchaseScenarioRows(sql, actor, point);
      return { changes, storageAvailable: true, canSave: !isStagingUiMode() && !isMaintenanceMode(), identityKey };
    }
  } catch {
    console.warn("analytics.purchase_scenario.unavailable");
  }
  return { changes: [], storageAvailable: false, canSave: false, identityKey };
}
