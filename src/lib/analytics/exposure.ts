import "server-only";
import { getPostgresSql } from "@/lib/postgres/server";
import { buildSalesWhere } from "./query";
import { loadPlanningCatalog, planningPositionsSql } from "./planning";
import { resolvePlanningSales, type PlanningPosition } from "./planning-composition";
import { ingredientExposure } from "./sensitivity";
import type { ReportInput } from "./workspace";

export async function loadExposure({ filters, range, scope }: ReportInput) {
  const where = buildSalesWhere(filters, range, scope, {
    includedOnly: true,
    includeItemFilters: false,
    alias: "s"
  });
  return getPostgresSql().begin(async (sql) => {
    await sql.unsafe("set transaction isolation level repeatable read, read only");
    await sql.unsafe("set local statement_timeout='15s'");
    await sql.unsafe("set local jit=off");
    const catalog = await loadPlanningCatalog(sql);
    const positions = await sql.unsafe<(PlanningPosition & { gross: number })[]>(
      planningPositionsSql(`${where.text} and s.sale_count_eligible and i.operation_type='sale'`),
      where.values as never[]
    );
    const prices = new Map(
      catalog.products.map((p) => [p.id, Number((p as typeof p & { price: number }).price)])
    );
    return ingredientExposure(
      resolvePlanningSales({ ...catalog, positions }),
      catalog.ingredients,
      prices,
      positions.map((p) => p.gross)
    );
  });
}
export type ExposureReport = Awaited<ReturnType<typeof loadExposure>>;
