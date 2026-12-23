import { ShieldCheck, UsersRound } from "lucide-react";
import { redirect } from "next/navigation";
import { AnalyticsFilterBar } from "@/components/admin/analytics/AnalyticsFilterBar";
import { AnalyticsSubnav } from "@/components/admin/analytics/AnalyticsSubnav";
import { AudienceAnalytics } from "@/components/admin/analytics/AudienceAnalytics";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getAudienceDashboard } from "@/lib/analytics/audience";
import { getAnalyticsFilterOptions } from "@/lib/analytics/dashboard";
import { parseAnalyticsFilters } from "@/lib/analytics/filters";
import { getAnalyticsScope } from "@/lib/analytics/permissions";
import { getAnalyticsRange } from "@/lib/analytics/periods";

type PageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

export const dynamic = "force-dynamic";

export default async function AudiencePage({ searchParams }: PageProps) {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login");
  if (staff.role === "cook") redirect("/kitchen");
  if (staff.role === "cashier") redirect("/pos");

  const filters = parseAnalyticsFilters(searchParams ? await searchParams : {});
  const range = getAnalyticsRange({ period: filters.period, dateFrom: filters.dateFrom, dateTo: filters.dateTo });
  const scope = await getAnalyticsScope();
  const [dashboard, options] = await Promise.all([
    getAudienceDashboard({ filters, range, scope }),
    getAnalyticsFilterOptions(scope)
  ]);

  return (
    <main className="admin-content admin-content-wide analytics-page">
      <header className="admin-heading analytics-heading">
        <div>
          <h1>Гости и повторные визиты</h1>
        </div>
        <div className="analytics-heading-actions"><span><UsersRound size={16} />{dashboard.rangeLabel}</span></div>
      </header>

      <AnalyticsSubnav restricted={scope.role === "manager"} active="audience" />
      <AnalyticsFilterBar filters={filters} options={options} />

      {scope.role === "manager" && <div className="analytics-scope-note">
        <ShieldCheck size={16} />
        <span>Показаны только назначенные точки</span>
      </div>}

      <AudienceAnalytics dashboard={dashboard} />
    </main>
  );
}
