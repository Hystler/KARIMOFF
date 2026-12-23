import "server-only";

import { getPostgresSql } from "@/lib/postgres/server";
import { buildRetentionQuery, type RetentionDashboard } from "./retention-query";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "./types";

export async function getRetentionDashboard(params: { filters: AnalyticsFilters; range: AnalyticsRange; scope: AnalyticsScope }) {
  const query = buildRetentionQuery(params);
  const [result] = await getPostgresSql().unsafe<{ data: RetentionDashboard }[]>(query.text, query.values as never[]);
  return result.data;
}
