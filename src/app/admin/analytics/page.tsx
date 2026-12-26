import { AlertTriangle, Clock3, DatabaseZap, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { AnalyticsFilterBar } from "@/components/admin/analytics/AnalyticsFilterBar";
import { AnalyticsOverview } from "@/components/admin/analytics/AnalyticsOverview";
import { AnalyticsRefreshButton } from "@/components/admin/analytics/AnalyticsRefreshButton";
import { DeliveryAnalyticsOverview } from "@/components/admin/analytics/DeliveryAnalyticsOverview";
import { AnalyticsOverviewContents, AnalyticsSubnav } from "@/components/admin/analytics/AnalyticsSubnav";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getAnalyticsDashboard } from "@/lib/analytics/dashboard";
import { getDeliveryAnalyticsSummary } from "@/lib/analytics/delivery";
import { getFulfillmentOverview } from "@/lib/analytics/fulfillment-overview";
import { parseAnalyticsFilters } from "@/lib/analytics/filters";
import { getAnalyticsScope } from "@/lib/analytics/permissions";
import { getAnalyticsRange } from "@/lib/analytics/periods";

type PageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({ searchParams }: PageProps) {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login");
  if (staff.role === "cook") redirect("/kitchen");
  if (staff.role === "cashier") redirect("/pos");

  const filters = parseAnalyticsFilters(searchParams ? await searchParams : {});
  const range = getAnalyticsRange({
    period: filters.period,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo
  });
  const scope = await getAnalyticsScope();
  const [dashboard, deliverySummary, fulfillment] = await Promise.all([
    getAnalyticsDashboard({ filters, range, scope }),
    filters.fulfillment === "pickup" ? Promise.resolve(null) : getDeliveryAnalyticsSummary({ filters, range, scope }),
    getFulfillmentOverview({ filters, range, scope }).catch(() => null)
  ]);
  const updatedLabel = dashboard.updatedAt
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Moscow"
      }).format(new Date(dashboard.updatedAt))
    : "данных пока нет";
  const evotorSyncLabel = dashboard.intelligence.lastEvotorSyncAt
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Moscow"
      }).format(new Date(dashboard.intelligence.lastEvotorSyncAt))
    : "ещё не выполнялась";

  return (
    <main className="admin-content admin-content-wide analytics-page">
      <header className="admin-heading analytics-heading">
        <div>
          <h1>Аналитика</h1>
        </div>
        <div className="analytics-heading-actions">
          <span><Clock3 size={16} />Обновлено {updatedLabel}</span>
          {process.env.ACORE_DEMO === "1" ? (
            <span><DatabaseZap size={16} />Демоданные · касса отключена</span>
          ) : (
            <span className={dashboard.intelligence.stale ? "is-stale" : ""}>
              {dashboard.intelligence.stale ? <AlertTriangle size={16} /> : <DatabaseZap size={16} />}
              Касса · {evotorSyncLabel}
            </span>
          )}
          <AnalyticsOverviewContents />
          <AnalyticsRefreshButton />
        </div>
      </header>

      <AnalyticsSubnav restricted={scope.role === "manager"} active="overview" />
      <AnalyticsFilterBar filters={filters} options={dashboard.options} />

      {scope.role === "manager" && scope.locationIds?.length === 0 ? (
        <div className="admin-alert admin-alert-warning mt-5">
          Управляющему пока не назначена ни одна точка. Обратитесь к владельцу.
        </div>
      ) : null}

      {scope.role === "manager" && !!scope.locationIds?.length && <div className="analytics-scope-note">
        <ShieldCheck size={16} />
        <span>Показаны только назначенные точки</span>
      </div>}

      <AnalyticsOverview dashboard={dashboard} fulfillment={fulfillment} delivery={deliverySummary ? <DeliveryAnalyticsOverview summary={deliverySummary} /> : null} />
    </main>
  );
}
