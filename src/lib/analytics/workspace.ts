import "server-only";
import { redirect } from "next/navigation";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getAccessibleOrderLocations } from "@/lib/order-flow/access";
import { getPostgresSql } from "@/lib/postgres/server";
import { getAnalyticsFilterOptions } from "./dashboard";
import { parseAnalyticsFilters } from "./filters";
import { getAnalyticsScope } from "./permissions";
import { getAnalyticsRange } from "./periods";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "./types";

export type ReportInput = { filters: AnalyticsFilters; range: AnalyticsRange; scope: AnalyticsScope };
export type ReportProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

export async function reportContext(props: ReportProps, section: "hall" | "sales" | "network" = "sales") {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login");
  if (staff.role === "cook") redirect("/kitchen");
  if (staff.role === "cashier") redirect("/pos");
  const scope = await getAnalyticsScope();
  const raw = section === "network" ? {} : ((await props.searchParams) ?? {});
  const { period, from, to, location, cost } = raw;
  // No invisible journal filters in management reports.
  const filters = parseAnalyticsFilters({ period, from, to, location, cost });
  const range = getAnalyticsRange({
    period: filters.period,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo
  });
  const locations =
    section === "network"
      ? []
      : section === "hall"
        ? (await getAccessibleOrderLocations(staff)).map((row) => ({
            value: "order:location:" + row.id,
            label: row.name
          }))
        : (await getAnalyticsFilterOptions(scope)).locations;
  if (filters.location?.startsWith("pos_evotor:store:") && scope.locationIds === null) {
    const [store] = await getPostgresSql()<{ key: string }[]>`
      select 'order:location:' || location_id::text as key from evotor_stores
      where 'pos_evotor:store:' || id::text = ${filters.location}`;
    if (store?.key) filters.location = store.key;
  }
  const unavailable = !!filters.location && !locations.some((l) => l.value === filters.location);
  const denied = (section === "network" && scope.role === "manager") || scope.locationIds?.length === 0;
  return { filters, range, scope, locations, denied, unavailable, raw };
}

export type ReportContext = Awaited<ReturnType<typeof reportContext>>;
