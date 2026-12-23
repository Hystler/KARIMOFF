import "server-only";

import { getPostgresSql } from "@/lib/postgres/server";
import { analyzeDemandHistory, type DemandObservation } from "./demand-history";
import { addCalendarDays, getDateKey, startOfZonedDay } from "./periods";
import { buildSalesWhere } from "./query";
import type { ReportInput } from "./workspace";

export async function loadScenarioDemandHistory(input: ReportInput) {
  const today = getDateKey(new Date(), input.range.timezone);
  const end = input.range.toDateKeyExclusive < today ? input.range.toDateKeyExclusive : today;
  const from = addCalendarDays(end, -28);
  const range = { ...input.range, fromDateKey: from, toDateKeyExclusive: end,
    from: startOfZonedDay(from, input.range.timezone), to: startOfZonedDay(end, input.range.timezone) };
  const where = buildSalesWhere(input.filters, range, input.scope, { alias: "s", includedOnly: true, includeItemFilters: false });
  const rows = await getPostgresSql().begin(async (sql) => {
    await sql.unsafe("set transaction read only");
    await sql.unsafe("set local statement_timeout='8s'");
    return sql.unsafe<DemandObservation[]>(`
      select (s.analytics_at at time zone 'Europe/Moscow')::date::text as date,
        sum(s.net_revenue)::float8 as revenue, count(*) filter (where s.sale_count_eligible)::int as orders
      from public.canonical_analytics_sales s where ${where.text} group by 1 order by 1
    `, where.values as never[]);
  });
  return analyzeDemandHistory(rows, end);
}
